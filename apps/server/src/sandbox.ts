import {
  Engine,
  Practice,
  Store,
  claimReview,
  failReview,
  stepReview,
  withdraw,
} from '../../../src/index.ts'
import type { Fixtures, Host, LearningPolicy, LearningTimeline, Model, Value } from '../../../src/index.ts'

export type RunSummary = {
  run: string
  title: string
  revision: number
  status: string
  coverage: LearningTimeline['coverage']
  turnCount: number
  pendingCount: number
  attentionCount: number
  verdictCount: number
  latestAt: number | null
}

const ticketExpected = (input: string) => input.split('|').at(-1)!.trim().toUpperCase()
const upperExpected = (input: string) => input.toUpperCase()

function outputField(value: Value): string {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.output === 'string') {
    return value.output
  }
  throw new Error('expected receipt output field')
}

function trainTicketWithoutSpaces(engine: Engine, agent: string, contract: string, source = 'training') {
  const practice = new Practice(engine.school(agent))
  for (const s of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed']) {
    practice.review(
      { contract, description: 'Uppercase the trimmed last field', source },
      s,
      s.split('|').at(-1)!.toUpperCase(),
    )
  }
}

function trainCaps(engine: Engine, agent: string, contract: string, source = 'training') {
  const practice = new Practice(engine.school(agent))
  for (const s of ['alpha', 'bravo', 'charlie', 'delta', 'echo']) {
    practice.review(
      { contract, description: 'Uppercase the entire input text', source },
      s,
      upperExpected(s),
    )
  }
}

function createDemoHost(models: Record<string, Model>, fixtures?: Fixtures): Host {
  return {
    world: 'demo',
    roles: {
      analyst: {
        mission: 'Process synthetic tickets using verified procedures.',
        tools: ['example'],
      },
    },
    models,
    tools: {
      example: {
        mode: 'pure',
        version: '1',
        description: 'Synthetic unverified example lookup',
        async run(input) {
          return input === 'east| moss ' ? 'MOSS' : null
        },
      },
    },
    fixtures,
  }
}

function createLabHost(models: Record<string, Model>): Host {
  return {
    world: 'lab',
    roles: {
      lead: { mission: 'Coordinate delegated work cleanly.', team: ['peer'] },
      peer: { mission: 'Execute bounded sub-tasks.' },
    },
    models,
  }
}

const archivePolicy: LearningPolicy = {
  version: 'archive-policy/1',
  retain(event) {
    return !event.goal.includes('[restricted]')
  },
}

function createArchiveHost(models: Record<string, Model>, fixtures?: Fixtures): Host {
  return {
    world: 'archive',
    roles: {
      keeper: { mission: 'Maintain historical and edge-case synthetic timelines.' },
    },
    models,
    learning: archivePolicy,
    fixtures,
  }
}

export function initSandboxMeta(db: Store) {
  db.db.exec(`
    CREATE TABLE IF NOT EXISTS sandbox_run_label(
      world TEXT NOT NULL,
      agent TEXT NOT NULL,
      run TEXT NOT NULL,
      title TEXT NOT NULL,
      PRIMARY KEY(world, agent, run)
    );
  `)
}

export function labelSandboxRun(db: Store, world: string, agent: string, run: string, title: string) {
  initSandboxMeta(db)
  db.run(
    `INSERT INTO sandbox_run_label(world, agent, run, title) VALUES(?,?,?,?)
     ON CONFLICT(world, agent, run) DO UPDATE SET title=excluded.title`,
    world,
    agent,
    run,
    title,
  )
}

function seedLegacyUntrackedRun(db: Store, at: number) {
  const runId = 'legacy-untracked-run-0001'
  const frameId = 'legacy-frame-0001'
  const job = {
    id: runId,
    owner: 'keeper',
    world: 'archive',
    created: at,
    expires: at + 600_000,
    rev: 2,
    status: 'done',
    spent: 1,
    budget: {
      calls: 4,
      frames: 12,
      depth: 3,
      parallel: 3,
      contextBytes: 16_000,
      deadlineMs: 600_000,
      timeoutMs: 45_000,
    },
    frames: [
      {
        id: frameId,
        agent: 'keeper',
        goal: 'legacy computation',
        model: 'legacy-model',
        parent: null,
        input: [1, 2],
        status: 'done',
        steps: 1,
        depth: 0,
        trace: [{ op: 'answer', result: 3 }],
        result: 3,
      },
    ],
  }
  const journal = [
    { at, rev: 1, kind: 'started', status: 'ready', detail: { agent: 'keeper', goal: 'legacy computation' } },
    {
      at: at + 50,
      rev: 2,
      kind: 'checkpoint',
      status: 'done',
      detail: [{ agent: 'keeper', frame: frameId, model: 'legacy-model', action: { op: 'answer', value: 3 } }],
    },
  ]
  db.transaction(() => {
    db.run('INSERT INTO runs VALUES(?,?,?,?)', runId, 'archive', 2, JSON.stringify(job))
    for (const entry of journal) {
      db.run('INSERT INTO journal VALUES(?,?,?)', runId, entry.rev, JSON.stringify(entry))
    }
  })
  labelSandboxRun(db, 'archive', 'keeper', runId, 'Legacy untracked run (pre-accounting)')
}

export async function runSuccessionMistake(engine: Engine, contract: string, models: Record<string, Model>) {
  models.default = {
    id: 'author',
    async decide(c) {
      if (!c.observations.length) return { op: 'apply', contract, input: c.input }
      return { op: 'tool', name: 'example', input: c.input }
    },
  }
  const job = engine.start('analyst', 'Uppercase the trimmed last field', 'east| moss ')
  await engine.step(job.id)
  await engine.step(job.id)
  await engine.step(job.id)
  models.default = {
    id: 'successor',
    async decide(c) {
      if (c.observations.length >= 2) {
        const [receipt, example] = c.observations
        if (outputField(receipt.result) !== example.result) {
          return { op: 'abstain', reason: 'The example and program disagree.' }
        }
      }
      const match = c.skills.find((s) => s.contract === contract && s.compatible)
      return match
        ? { op: 'perform', contract, version: match.version }
        : { op: 'abstain', reason: 'No active skill.' }
    },
  }
  return engine.drive(job.id)
}

export async function seedSyntheticDatabase(db: Store, baseNow = Date.now()) {
  let clock = baseNow - 8 * 86_400_000
  const prevClock = db.clock
  db.clock = () => clock
  initSandboxMeta(db)

  try {
    // 1. Archive run seeded 8 days ago so its review obligation is naturally expired at baseNow.
    const archiveModels: Record<string, Model> = {
      default: {
        id: 'archive-controller',
        async decide() {
          return { op: 'answer', value: 'expired-claim' }
        },
      },
    }
    const oldArchive = new Engine(db, createArchiveHost(archiveModels))
    const expiredRun = await oldArchive.drive(oldArchive.start('keeper', 'Verify archived notice', null).id)
    labelSandboxRun(db, 'archive', 'keeper', expiredRun.id, 'Expired check (7-day window elapsed)')

    // Advance clock to current time (recent synthetic offsets, strictly <= baseNow).
    clock = baseNow - 600_000

    // --- DEMO WORLD (analyst) ---
    const demoModels: Record<string, Model> = {}
    const demoEngine = new Engine(db, createDemoHost(demoModels))

    // 1a. Succession: Mistaken receipt with checks still pending after abstention
    trainTicketWithoutSpaces(demoEngine, 'analyst', 'ticket_open')
    const openMistake = await runSuccessionMistake(demoEngine, 'ticket_open', demoModels)
    labelSandboxRun(db, 'demo', 'analyst', openMistake.id, 'Succession: Abstained with open checks')

    clock += 60_000
    // 1b. Succession: Oracle conflict suspends failing method, selection still open
    trainTicketWithoutSpaces(demoEngine, 'analyst', 'ticket_fail')
    const suspendedMistake = await runSuccessionMistake(demoEngine, 'ticket_fail', demoModels)
    const failEvent = demoEngine.learning(suspendedMistake.id).events.find((e) => e.outcome === 'apply')!
    const failSkillId = demoEngine.school('analyst').current('ticket_fail')!.id
    clock += 15_000
    demoEngine.feedback('analyst', {
      kind: 'grade',
      id: 'oracle-fail-1',
      source: 'oracle',
      contract: 'ticket_fail',
      version: failSkillId,
      receipt: failEvent.refs[0],
      expected: 'MOSS',
    })
    labelSandboxRun(db, 'demo', 'analyst', suspendedMistake.id, 'Succession: Oracle conflict (method suspended)')

    clock += 60_000
    // 1c. Succession: Repaired procedure confirmed by oracle
    trainTicketWithoutSpaces(demoEngine, 'analyst', 'ticket_repaired')
    const brokenRun = await runSuccessionMistake(demoEngine, 'ticket_repaired', demoModels)
    const brokenEvent = demoEngine.learning(brokenRun.id).events.find((e) => e.outcome === 'apply')!
    const brokenId = demoEngine.school('analyst').current('ticket_repaired')!.id
    demoEngine.feedback('analyst', {
      kind: 'grade',
      id: 'oracle-repair-seed',
      source: 'oracle',
      contract: 'ticket_repaired',
      version: brokenId,
      receipt: brokenEvent.refs[0],
      expected: 'MOSS',
    })
    for (const sample of ['dock| birch ', 'lake| sand ']) {
      demoEngine.feedback('analyst', {
        kind: 'example',
        id: 'repair-' + sample,
        source: 'training',
        contract: 'ticket_repaired',
        description: 'Uppercase the trimmed last field',
        input: sample,
        expected: ticketExpected(sample),
      })
    }
    const repairedId = demoEngine.school('analyst').current('ticket_repaired')!.id
    demoModels.default = {
      id: 'successor',
      async decide() {
        return { op: 'perform', contract: 'ticket_repaired', version: repairedId }
      },
    }
    const repairedRun = await demoEngine.drive(demoEngine.start('analyst', 'Uppercase the trimmed last field', 'station| amber ').id)
    const repairedEvent = demoEngine.learning(repairedRun.id).events[0]
    clock += 5_000
    demoEngine.feedback('analyst', {
      kind: 'grade',
      id: 'oracle-repaired-ok',
      source: 'oracle',
      contract: 'ticket_repaired',
      version: repairedId,
      receipt: repairedEvent.refs[0],
      expected: 'AMBER',
    })
    labelSandboxRun(db, 'demo', 'analyst', repairedRun.id, 'Succession: Repaired method confirmed')

    clock += 60_000
    // 1d. Right value for the wrong question (grade confirmed + selection conflict)
    trainCaps(demoEngine, 'analyst', 'caps_mismatch')
    const capsId = demoEngine.school('analyst').current('caps_mismatch')!.id
    demoModels.default = {
      id: 'controller-v1',
      async decide() {
        return { op: 'perform', contract: 'caps_mismatch', version: capsId }
      },
    }
    const wrongQuestion = await demoEngine.drive(demoEngine.start('analyst', 'Lowercase the ticket field', 'Mix').id)
    const wqEvent = demoEngine.learning(wrongQuestion.id).events[0]
    clock += 3_000
    demoEngine.feedback('analyst', {
      kind: 'grade',
      id: 'oracle-caps-ok',
      source: 'oracle',
      contract: 'caps_mismatch',
      version: capsId,
      receipt: wqEvent.refs[0],
      expected: 'MIX',
    })
    clock += 4_000
    demoEngine.feedback('analyst', {
      kind: 'selection',
      id: 'selection-wrong-question',
      source: 'selection-referee',
      event: wqEvent.key,
      version: capsId,
      appropriate: false,
    })
    labelSandboxRun(db, 'demo', 'analyst', wrongQuestion.id, 'Right value, wrong question (grade confirmed, selection conflict)')

    clock += 60_000
    // 1e. Finished run with selection check still open
    const selectionPending = await demoEngine.drive(demoEngine.start('analyst', 'Normalize code word', 'Fern').id)
    const spEvent = demoEngine.learning(selectionPending.id).events[0]
    clock += 2_000
    demoEngine.feedback('analyst', {
      kind: 'grade',
      id: 'oracle-caps-pending-sel',
      source: 'oracle',
      contract: 'caps_mismatch',
      version: capsId,
      receipt: spEvent.refs[0],
      expected: 'FERN',
    })
    labelSandboxRun(db, 'demo', 'analyst', selectionPending.id, 'Completed run with selection check still pending')

    clock += 60_000
    // 1f. Stale verdict on older version after newer version was promoted
    trainTicketWithoutSpaces(demoEngine, 'analyst', 'ticket_stale')
    const staleV1 = demoEngine.school('analyst').current('ticket_stale')!.id
    demoModels.default = {
      id: 'stale-controller',
      async decide() {
        return { op: 'perform', contract: 'ticket_stale', version: staleV1 }
      },
    }
    const staleRun = await demoEngine.drive(demoEngine.start('analyst', 'Uppercase the trimmed last field', 'east| moss ').id)
    const staleEvent = demoEngine.learning(staleRun.id).events[0]
    const school = demoEngine.school('analyst')
    school.teach(
      'ticket_stale',
      'sealed',
      [
        { input: 'dock| birch ', expected: 'BIRCH' },
        { input: 'lake| sand ', expected: 'SAND' },
      ],
      'training-v2',
    )
    const v2Prop = school.propose('ticket_stale', [['split', '|'], ['at', -1], ['trim'], ['upper']], 'repair-v2')
    school.evaluate('ticket_stale', 'Uppercase the trimmed last field', v2Prop.id)
    clock += 8_000
    demoEngine.feedback('analyst', {
      kind: 'grade',
      id: 'oracle-stale-v1',
      source: 'oracle',
      contract: 'ticket_stale',
      version: staleV1,
      receipt: staleEvent.refs[0],
      expected: 'MOSS',
    })
    labelSandboxRun(db, 'demo', 'analyst', staleRun.id, 'Stale verdict referring to superseded version')

    clock += 60_000
    // 1g. Multi-turn repeat vs candidate vs none in a single run
    let noteTurn = 0
    demoModels.default = {
      id: 'note-controller',
      async decide() {
        noteTurn++
        if (noteTurn <= 2) return { op: 'note', text: 'Station marker observed steady' }
        return { op: 'answer', value: 'acknowledged' }
      },
    }
    const repeatRun = await demoEngine.drive(demoEngine.start('analyst', 'Record repeated observation', null).id)
    labelSandboxRun(db, 'demo', 'analyst', repeatRun.id, 'Repeat vs candidate commit decisions')

    // --- LAB WORLD (lead & peer) ---
    clock += 30_000
    const labEngine = new Engine(
      db,
      createLabHost({
        default: {
          id: 'lab-controller',
          async decide(c) {
            if (c.agent === 'lead' && !c.observations.length) {
              return { op: 'delegate', tasks: [{ agent: 'peer', goal: 'Inspect private child payload', input: 'secret' }] }
            }
            return { op: 'answer', value: 'delegated summary' }
          },
        },
      }),
    )
    const delegatedRun = await labEngine.drive(labEngine.start('lead', 'Coordinate delegated check', 'parent-input').id)
    labelSandboxRun(db, 'lab', 'lead', delegatedRun.id, 'Delegation boundary (child events omitted)')

    const peerOwnRun = await labEngine.drive(labEngine.start('peer', 'Independent peer task', 'peer-input').id)
    labelSandboxRun(db, 'lab', 'peer', peerOwnRun.id, 'Peer standalone run (isolated from lead)')

    // --- ARCHIVE WORLD (keeper) ---
    clock += 30_000
    const archiveEngine = new Engine(db, createArchiveHost(archiveModels))
    const archiveSchool = archiveEngine.school('keeper')
    for (const s of ['alpha', 'bravo', 'charlie', 'delta', 'echo']) {
      new Practice(archiveSchool).review(
        { contract: 'norm', description: 'Normalize text', source: 'archive-train' },
        s,
        s.toUpperCase(),
      )
    }
    const normV1 = archiveSchool.current('norm')!.id
    archiveModels.default = {
      id: 'archive-worker',
      async decide() {
        return { op: 'perform', contract: 'norm', version: normV1 }
      },
    }
    // 3a. Unresolved check after 3 transient fixture failures
    const unresolvedRun = await archiveEngine.drive(archiveEngine.start('keeper', 'Normalize entry', 'pine').id)
    const flakyFixtures: Fixtures = {
      keeper: {
        norm: {
          source: 'flaky-oracle',
          version: '1',
          check() {
            throw new Error('upstream fixture timeout')
          },
        },
      },
    }
    for (let i = 0; i < 3; i++) {
      stepReview(db, { world: 'archive', agent: 'keeper' }, flakyFixtures, archivePolicy, { retryDelayMs: 0 })
    }
    labelSandboxRun(db, 'archive', 'keeper', unresolvedRun.id, 'Unresolved check after three checker failures')

    // 3b. Leased active check + proposal obligation (test-program/1)
    let propTurn = 0
    archiveModels.default = {
      id: 'proposal-worker',
      async decide() {
        propTurn++
        if (propTurn === 1) {
          return { op: 'propose', contract: 'norm', program: [['trim'], ['upper']] }
        }
        return { op: 'perform', contract: 'norm', version: normV1 }
      },
    }
    const leasedRun = await archiveEngine.drive(archiveEngine.start('keeper', 'Propose and run norm', 'cedar').id)
    const activeFixtures: Fixtures = {
      keeper: {
        norm: {
          source: 'slow-oracle',
          version: '1',
          check(input, receiptId) {
            return { id: 'slow.' + receiptId, expected: String(input).toUpperCase() }
          },
        },
      },
    }
    // Claim without committing so grade-receipt/1 stays in 'leased' state.
    claimReview(db, { world: 'archive', agent: 'keeper' }, activeFixtures, archivePolicy, { leaseMs: 86_400_000 })
    labelSandboxRun(db, 'archive', 'keeper', leasedRun.id, 'Leased check & open test-program/1 obligation')

    // 3c. Cancelled check after source withdrawal
    for (const s of ['one', 'two', 'three', 'four', 'five']) {
      new Practice(archiveSchool).review(
        { contract: 'retractable', description: 'Uppercase word', source: 'retract-source' },
        s,
        s.toUpperCase(),
      )
    }
    const retractId = archiveSchool.current('retractable')!.id
    archiveModels.default = {
      id: 'retract-worker',
      async decide() {
        return { op: 'perform', contract: 'retractable', version: retractId }
      },
    }
    const cancelledRun = await archiveEngine.drive(archiveEngine.start('keeper', 'Run retractable skill', 'moss').id)
    withdraw(db, { world: 'archive', agent: 'keeper' }, 'retract-source')
    labelSandboxRun(db, 'archive', 'keeper', cancelledRun.id, 'Cancelled checks after source withdrawal')

    // 3d. Policy-withheld run
    archiveModels.default = {
      id: 'withheld-worker',
      async decide() {
        return { op: 'answer', value: 'sensitive-draft' }
      },
    }
    const withheldRun = await archiveEngine.drive(archiveEngine.start('keeper', '[restricted] Draft note', null).id)
    labelSandboxRun(db, 'archive', 'keeper', withheldRun.id, 'Withheld commit decision (retention denied)')

    // 3e. Legacy untracked run
    seedLegacyUntrackedRun(db, baseNow - 3_600_000)
  } finally {
    db.clock = prevClock
  }
}

export function createWorldEngines(db: Store): Record<string, Engine> {
  return {
    demo: new Engine(db, createDemoHost({})),
    lab: new Engine(db, createLabHost({})),
    archive: new Engine(db, createArchiveHost({})),
  }
}

export function summarizeTimeline(timeline: LearningTimeline, title?: string): RunSummary {
  let pendingCount = 0
  let attentionCount = 0
  let verdictCount = 0
  let latestAt: number | null = null

  for (const turn of timeline.turns) {
    if (latestAt === null || turn.at > latestAt) latestAt = turn.at
    for (const check of turn.checks) {
      if (check.state === 'pending' || check.state === 'leased') pendingCount++
      if (check.state === 'expired' || check.state === 'cancelled' || check.state === 'unresolved') {
        attentionCount++
      }
    }
    for (const v of turn.verdicts) {
      verdictCount++
      if (latestAt === null || v.at > latestAt) latestAt = v.at
      if (v.verdict === 'conflict' || v.suspended) attentionCount++
    }
  }

  return {
    run: timeline.run,
    title: title ?? `Run ${timeline.run.slice(0, 8)}`,
    revision: timeline.revision,
    status: timeline.status,
    coverage: timeline.coverage,
    turnCount: timeline.turns.length,
    pendingCount,
    attentionCount,
    verdictCount,
    latestAt,
  }
}

export function listRunsForOwner(db: Store, engine: Engine, world: string, agent: string): RunSummary[] {
  initSandboxMeta(db)
  const labels = new Map<string, string>()
  for (const row of db.rows('SELECT run, title FROM sandbox_run_label WHERE world=? AND agent=?', world, agent)) {
    labels.set(String(row.run), String(row.title))
  }
  const rows = db.rows('SELECT id, state FROM runs WHERE owner=? ORDER BY rowid DESC', world)
  const summaries: RunSummary[] = []
  for (const row of rows) {
    let parsed: { owner?: unknown }
    try {
      parsed = JSON.parse(String(row.state)) as { owner?: unknown }
    } catch {
      continue
    }
    if (parsed.owner !== agent) continue
    const timeline = engine.timeline(agent, String(row.id))
    summaries.push(summarizeTimeline(timeline, labels.get(timeline.run)))
  }
  return summaries
}

/** Host-only simulation helper for live polling demos: creates a pending run, then grades it later. */
export async function startDelayedDemoRun(db: Store): Promise<{ runId: string; gradeDelayed: () => void }> {
  const models: Record<string, Model> = {}
  const engine = new Engine(db, createDemoHost(models))
  const contract = 'ticket_live_demo'
  if (!engine.school('analyst').current(contract)) {
    trainTicketWithoutSpaces(engine, 'analyst', contract)
  }
  const run = await runSuccessionMistake(engine, contract, models)
  labelSandboxRun(db, 'demo', 'analyst', run.id, 'Live delayed verdict demo (watch polling)')
  return {
    runId: run.id,
    gradeDelayed() {
      const reviewer = new Engine(
        db,
        createDemoHost(
          {},
          {
            analyst: {
              [contract]: {
                source: 'oracle',
                version: '1',
                check(input, rId) {
                  return { id: 'live.' + rId, expected: ticketExpected(String(input)) }
                },
              },
            },
          },
        ),
      )
      reviewer.review('analyst')
    },
  }
}
