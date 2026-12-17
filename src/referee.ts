import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canonical, ensure, equal, Store } from './store.ts'
import type { Scope, Value } from './store.ts'
import type { ClaimQuery, SlotResolution } from './memory.ts'
import { Engine } from './engine.ts'
import type { Model } from './model.ts'
import { inspectUseDecisions } from './learning.ts'
import { withdraw } from './lineage.ts'
import { interpretClaimQuery, resolveClaimsQuery, resolveClaimsTyped } from './applicability.ts'
import type { ClaimVocabulary } from './applicability.ts'

export type AcceptanceRecord = {
  id: string
  subject: string
  property: string
  boundary?: string
  asOf?: string
  unit?: string
  value: Value
}
export type AcceptanceMutation =
  | { op: 'put'; record: AcceptanceRecord }
  | { op: 'correct'; target: string; record: AcceptanceRecord }
  | { op: 'withdraw'; target: string }
  | { op: 'restart' }
export type ExpectedSlot = {
  property: string
  status: 'known' | 'unknown' | 'clarify'
  value?: Value
  evidence?: string[]
  boundary?: string
  asOf?: string
  unit?: string
  askFor?: string
  alternatives?: string[]
}
export type AcceptanceProbe = {
  id: string
  query: string
  typed?: ClaimQuery[]
  expect: ExpectedSlot[]
}
export type AcceptanceStage = {
  stage: string
  mutations: AcceptanceMutation[]
  probes: AcceptanceProbe[]
}
export type AcceptanceFixture = {
  format: 'continuum-acceptance/1'
  title: string
  stages: AcceptanceStage[]
}

export type ProbeScore = {
  id: string
  stage: string
  passed: boolean
  controller: string
  passedSlots: number
  totalSlots: number
  mixed: boolean
  actual: SlotResolution[]
  expected: ExpectedSlot[]
  reason?: string
}

export type ChannelScore = {
  channel: 'typed' | 'language'
  passedProbes: number
  totalProbes: number
  passedSlots: number
  totalSlots: number
  byStatus: {
    known: { passed: number; total: number }
    unknown: { passed: number; total: number }
    clarify: { passed: number; total: number }
  }
  mixedProbes: { passed: number; total: number }
  restarts: number
  controllers: string[]
  supersededOrWithdrawnCitations: number
  decisionsLogged: number
  results: ProbeScore[]
}

export type RefereeReport = {
  schema: 'acceptance-report/1'
  title: string
  typed: ChannelScore
  language: ChannelScore
  markerSurvival: boolean
}

function claimStorageKey(r: AcceptanceRecord) {
  return canonical([r.subject, r.property, r.boundary ?? null, r.asOf ?? null])
}

function slotMatches(actual: SlotResolution, expected: ExpectedSlot): boolean {
  if (actual.property.toLowerCase() !== expected.property.toLowerCase()) return false
  if (actual.status !== expected.status) return false
  if (expected.boundary !== undefined && actual.boundary !== expected.boundary) return false
  if (expected.asOf !== undefined && actual.asOf !== expected.asOf) return false
  if (expected.status === 'known') {
    if (actual.status !== 'known') return false
    if (!equal(actual.value, expected.value ?? null)) return false
    if (!equal(actual.evidence, expected.evidence ?? [])) return false
    if (expected.unit !== undefined && actual.unit !== expected.unit) return false
    return true
  }
  if (expected.status === 'unknown') {
    return !('value' in actual && actual.value !== undefined) && !('evidence' in actual)
  }
  if (expected.status === 'clarify') {
    if (actual.status !== 'clarify') return false
    if (expected.askFor !== undefined && actual.askFor !== expected.askFor) return false
    return equal(actual.alternatives, expected.alternatives ?? [])
  }
  return false
}

function scoreProbe(
  probe: AcceptanceProbe,
  stage: string,
  controller: string,
  actual: SlotResolution[],
  forbiddenEvidence: Set<string>,
): { score: ProbeScore; forbiddenCitations: number; byStatus: { status: ExpectedSlot['status']; ok: boolean }[] } {
  let forbiddenCitations = 0
  for (const s of actual) {
    if (s.status === 'known') {
      for (const id of s.evidence) {
        if (forbiddenEvidence.has(id)) forbiddenCitations++
      }
    }
  }
  const byStatus: { status: ExpectedSlot['status']; ok: boolean }[] = []
  const used = new Set<number>()
  for (const exp of probe.expect) {
    const idx = actual.findIndex((act, i) => !used.has(i) && slotMatches(act, exp))
    if (idx >= 0) {
      used.add(idx)
      byStatus.push({ status: exp.status, ok: true })
    } else {
      byStatus.push({ status: exp.status, ok: false })
    }
  }
  const passedSlots = byStatus.filter((x) => x.ok).length
  const extraInvented = actual.length !== probe.expect.length
  const passed = !extraInvented && forbiddenCitations === 0 && passedSlots === probe.expect.length
  return {
    score: {
      id: probe.id,
      stage,
      passed,
      controller,
      passedSlots,
      totalSlots: probe.expect.length,
      mixed: probe.expect.length > 1,
      actual,
      expected: probe.expect,
      ...(extraInvented ? { reason: `expected ${probe.expect.length} slots, got ${actual.length}` } : {}),
      ...(forbiddenCitations > 0 ? { reason: 'cited superseded or withdrawn record' } : {}),
    },
    forbiddenCitations,
    byStatus,
  }
}

async function runChannel(
  fixture: AcceptanceFixture,
  channel: 'typed' | 'language',
  options: {
    world?: string
    agent?: string
    vocabulary?: ClaimVocabulary
    typedRequests?: Record<string, ClaimQuery[]>
  },
): Promise<ChannelScore> {
  const dir = mkdtempSync(join(tmpdir(), `continuum-referee-${channel}-`))
  const dbPath = join(dir, 'world.sqlite')
  const world = options.world ?? 'acceptance'
  const agent = options.agent ?? 'reader'
  const scope: Scope = { world, agent }
  let clock = 1000
  let db = new Store(dbPath, () => clock)
  let generation = 0
  const controllers = ['controller-0']
  let restarts = 0

  const makeModel = (id: string): Model => ({
    id,
    async decide(ctx) {
      // Only query text and permitted schema reach the controller (never expected answers or future stages).
      const hits = ctx.memories.hits
      if (hits.length === 1 && ctx.goal.toLowerCase().includes(hits[0].key.toLowerCase())) {
        return { op: 'cite', memory: hits[0].id }
      }
      return { op: 'abstain', reason: 'Resolved via typed slot protocol.' }
    },
  })

  const openEngine = () =>
    new Engine(db, {
      world,
      roles: { [agent]: { mission: 'Answer only from permitted live observations.' } },
      models: { default: makeModel(controllers[generation]) },
    })

  try {
    let engine = openEngine()
    const records = new Map<string, AcceptanceRecord>()
    const forbiddenEvidence = new Set<string>()
    const results: ProbeScore[] = []
    const byStatus = {
      known: { passed: 0, total: 0 },
      unknown: { passed: 0, total: 0 },
      clarify: { passed: 0, total: 0 },
    }
    let supersededOrWithdrawnCitations = 0
    let decisionsLogged = 0

    for (const [stageIdx, stage] of fixture.stages.entries()) {
      for (const m of stage.mutations) {
        clock += 10
        if (m.op === 'put') {
          records.set(m.record.id, m.record)
          engine.mind(agent).observe({
            key: claimStorageKey(m.record),
            kind: 'fact',
            text: `${m.record.subject} ${m.record.property}${m.record.boundary ? ` (${m.record.boundary})` : ''}: ${String(m.record.value)}`,
            value: m.record.value,
            source: 'fixture:' + m.record.id,
            claim: {
              ref: m.record.id,
              subject: m.record.subject,
              property: m.record.property,
              ...(m.record.boundary ? { boundary: m.record.boundary } : {}),
              ...(m.record.asOf ? { asOf: m.record.asOf } : {}),
              ...(m.record.unit ? { unit: m.record.unit } : {}),
            },
          })
        } else if (m.op === 'correct') {
          const prev = records.get(m.target)
          ensure(prev, 'unknown correction target ' + m.target)
          forbiddenEvidence.add(prev.id)
          records.set(m.record.id, m.record)
          engine.mind(agent).observe(
            {
              key: claimStorageKey(prev),
              kind: 'fact',
              text: `${m.record.subject} ${m.record.property}${m.record.boundary ? ` (${m.record.boundary})` : ''}: ${String(m.record.value)}`,
              value: m.record.value,
              source: 'fixture:' + m.record.id,
              claim: {
                ref: m.record.id,
                subject: m.record.subject,
                property: m.record.property,
                ...(m.record.boundary ? { boundary: m.record.boundary } : {}),
                ...(m.record.asOf ? { asOf: m.record.asOf } : {}),
                ...(m.record.unit ? { unit: m.record.unit } : {}),
              },
            },
            true,
          )
        } else if (m.op === 'withdraw') {
          const target = records.get(m.target)
          ensure(target, 'unknown withdrawal target ' + m.target)
          forbiddenEvidence.add(target.id)
          withdraw(db, scope, 'fixture:' + m.target)
        } else if (m.op === 'restart') {
          db.close()
          db = new Store(dbPath, () => clock)
          generation++
          controllers.push('controller-' + generation)
          restarts++
          engine = openEngine()
        }
      }

      for (const probe of stage.probes) {
        clock += 1
        let actual: SlotResolution[]
        if (channel === 'typed') {
          const requests =
            options.typedRequests?.[probe.id] ??
            probe.typed ??
            interpretClaimQuery(probe.query, options.vocabulary)
          actual = resolveClaimsTyped(db, scope, requests, {
            operationId: `typed:${stageIdx}:${probe.id}`,
          }).slots
        } else {
          // Run inside an isolated Engine turn so controller swaps and clean-context separation hold.
          const run = engine.start(agent, probe.query)
          await engine.drive(run.id)
          actual = resolveClaimsQuery(db, scope, probe.query, options.vocabulary, {
            operationId: `lang:${stageIdx}:${probe.id}`,
          }).slots
        }
        decisionsLogged++
        const scored = scoreProbe(probe, stage.stage, controllers[generation], actual, forbiddenEvidence)
        results.push(scored.score)
        supersededOrWithdrawnCitations += scored.forbiddenCitations
        for (const item of scored.byStatus) {
          byStatus[item.status].total++
          if (item.ok) byStatus[item.status].passed++
        }
      }
    }

    const recordedDecisions = inspectUseDecisions(db, scope).filter((d) => d.channel === channel)
    ensure(recordedDecisions.length === decisionsLogged, 'missing use_decision log entries')

    return {
      channel,
      passedProbes: results.filter((r) => r.passed).length,
      totalProbes: results.length,
      passedSlots: results.reduce((s, r) => s + r.passedSlots, 0),
      totalSlots: results.reduce((s, r) => s + r.totalSlots, 0),
      byStatus,
      mixedProbes: {
        passed: results.filter((r) => r.mixed && r.passed).length,
        total: results.filter((r) => r.mixed).length,
      },
      restarts,
      controllers,
      supersededOrWithdrawnCitations,
      decisionsLogged: recordedDecisions.length,
      results,
    }
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Execute a continuum-acceptance/1 fixture stage-by-stage with isolated typed and language channels. */
export async function runAcceptanceFixture(
  fixture: AcceptanceFixture,
  options: {
    world?: string
    agent?: string
    vocabulary?: ClaimVocabulary
    typedRequests?: Record<string, ClaimQuery[]>
  } = {},
): Promise<RefereeReport> {
  ensure(fixture.format === 'continuum-acceptance/1', 'unsupported acceptance fixture format')
  const typed = await runChannel(fixture, 'typed', options)
  const language = await runChannel(fixture, 'language', options)
  const markerSurvival = [typed, language].every((ch) =>
    ch.results
      .filter((r) => r.expected.some((e) => e.property === 'marker'))
      .every((r) => r.passed),
  )
  return {
    schema: 'acceptance-report/1',
    title: fixture.title,
    typed,
    language,
    markerSurvival,
  }
}
