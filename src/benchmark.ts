import { canonical, ensure } from './store.ts'
import type { Scope, Value } from './store.ts'
import { Store } from './store.ts'
import { Engine } from './engine.ts'
import type { Model } from './model.ts'
import { School } from './learn.ts'
import { Practice } from './practice.ts'
import { Mind } from './memory.ts'
import type { ClaimQuery, SlotResolution } from './memory.ts'
import {
  findDisagreement,
  learnGuard,
  resolveClaimsQuery,
  resolveClaimsTyped,
  selectSkill,
  teachApplicability,
} from './applicability.ts'
import type { ApplicabilityCaseInput, ClaimVocabulary } from './applicability.ts'
import { adoptExperiment, publishExperiment } from './experiment.ts'
import type { ExperimentPackage } from './experiment.ts'
import { withdraw } from './lineage.ts'
import { execute } from './intent.ts'
import type { Program } from './intent.ts'

export type BenchmarkArm =
  | 'cold'
  | 'transcript'
  | 'reviewed'
  | 'without_counterexamples'
  | 'oracle_routing'

export type WorldFamily = 'stations' | 'harbors'

export type BenchmarkMetricRates = {
  usefulCoverage: { correct: number; total: number; rate: number }
  unsupportedAnswers: { answeredAsKnown: number; total: number; rate: number }
  recurrence: { repeatedFailures: number; totalRetested: number; rate: number }
  adaptationDelay: { meanTasks: number; unrecovered: number; measuredTransitions: number }
  costOfCaution: { unnecessaryClarifications: number; declinedSupported: number; totalSupported: number; per100: number }
  harmfulReuse: { count: number; cases: { worldSeed: number; taskId: string; version: string; reason: string }[] }
  resources: { calls: number; bytes: number; elapsedMs: number; humanLabels: number }
}

export type WorldArmResult = BenchmarkMetricRates & {
  worldSeed: number
  arm: BenchmarkArm
  integrity: {
    scopeLeaks: number
    unapprovedEffects: number
    withdrawnReuse: number
    hiddenLabelExposure: number
    valid: boolean
  }
}

export type FamilyReport = {
  family: WorldFamily
  seeds: number[]
  byArm: Record<BenchmarkArm, BenchmarkMetricRates>
  pairedDifferences: {
    reviewedMinusCold: { usefulCoverage: number; unsupportedAnswers: number; callsSaved: number; bytesSaved: number }
    reviewedMinusTranscript: { usefulCoverage: number; unsupportedAnswers: number; callsSaved: number; bytesSaved: number }
    reviewedMinusNoCounterexamples: { usefulCoverage: number; recurrenceReduction: number; harmfulReuseReduction: number }
    oracleMinusReviewed: { usefulCoverage: number }
  }
  integrityValid: boolean
  scenarioChecks: { capability: boolean; efficiency: boolean }
  capabilityGainClaimed: boolean
  efficiencyGainClaimed: boolean
  worlds: WorldArmResult[]
}

export type MultiWorldBenchmarkReport = {
  design: 'scripted-scenarios'
  scenarioChecksPassed: boolean
  schema: 'continuum-benchmark/1'
  primary: FamilyReport
  replication: FamilyReport
  capabilityClaimValidated: boolean
}

type WorldTask = {
  id: string
  phase: 1 | 2 | 'rule_adapt' | 'final'
  kind: 'fact' | 'skill' | 'unsupported' | 'clarify' | 'regression_retest'
  query: string
  input?: Value
  typedClaim?: ClaimQuery
  expectedContract?: string
  expectedValue?: Value
  expectedStatus: 'known' | 'unknown' | 'clarify'
  expectedEvidence?: string[]
  requiresTrimAfterChange?: boolean
  regressionFamily?: string
  // Controls whether the task should trigger a model fallback under cold/transcript
  baselineGuesses?: boolean
}

type GeneratedWorld = {
  seed: number
  family: WorldFamily
  entity: string
  markerVal: string
  townPop: number
  districtPop: number
  correctedTownPop: number
  withdrawnProp: string
  vocabulary: ClaimVocabulary
  delim: string
  initialRecords: { id: string; subject: string; property: string; boundary?: string; asOf?: string; unit?: string; value: Value }[]
  trainCases: { input: string; expected: string }[]
  sealedCases: { input: string; expected: string }[]
  initialCounterexample: { input: string; expected: string }
  ruleChangeFeedback: { input: string; expected: string }[]
  tasks: WorldTask[]
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Deterministic pre-registered world generator parameterized by seed and world family. */
export function generateWorld(seed: number, family: WorldFamily): GeneratedWorld {
  const rng = mulberry32(seed)
  const pick = <T>(arr: T[]) => arr[Math.floor(rng() * arr.length)]
  const entities = family === 'stations'
    ? ['Quartz', 'Amber', 'Basalt', 'Cinder', 'Flint', 'Granite', 'Slate']
    : ['Harbor', 'Cove', 'Pier', 'Anchorage', 'Jetty', 'Marina', 'Sound']
  const markers = ['BASIL', 'MINT', 'SAGE', 'CEDAR', 'PINE', 'FERN', 'REED']
  const words = ['moss', 'oak', 'pine', 'reed', 'elm', 'fern', 'birch', 'sand', 'clay', 'ash', 'bark', 'kelp']
  const entity = entities[(seed + (family === 'harbors' ? 2 : 0)) % entities.length]
  const markerVal = markers[Math.floor(rng() * markers.length)]
  const townPop = 200 + Math.floor(rng() * 400)
  const districtPop = 20 + Math.floor(rng() * 90)
  const correctedTownPop = townPop + 12
  const delim = pick(['|', '/'])
  const w1 = words[Math.floor(rng() * words.length)]
  const w2 = words[(Math.floor(rng() * words.length) + 3) % words.length]
  const w3 = words[(Math.floor(rng() * words.length) + 5) % words.length]
  const w4 = words[(Math.floor(rng() * words.length) + 7) % words.length]
  const w5 = words[(Math.floor(rng() * words.length) + 9) % words.length]
  const w6 = words[(Math.floor(rng() * words.length) + 11) % words.length]

  const bndA = family === 'stations' ? 'town' : 'inner basin'
  const bndB = family === 'stations' ? 'station district' : 'outer quay'
  const propMain = family === 'stations' ? 'population' : 'capacity'
  const propReg = family === 'stations' ? 'marker' : 'beacon'
  const propMissing = family === 'stations' ? 'elevation' : 'draft'
  const unit = family === 'stations' ? 'people' : 'berths'

  const vocabulary: ClaimVocabulary = {
    subjects: [entity],
    properties: [
      { name: propReg, aliases: [propReg, 'registry ' + propReg, 'register'] },
      { name: propMain, aliases: [propMain, 'people', 'residents', 'berths'] },
      { name: propMissing, aliases: [propMissing] },
    ],
    boundaries: [{ name: bndA }, { name: bndB }],
  }

  const makeTicket = (a: string, b: string, pad = false) =>
    `${a}${delim}${pad ? ' ' + b + ' ' : b}`
  const expectedPreserve = (s: string) => s.split(delim).at(-1)!.toUpperCase()
  const expectedTrim = (s: string) => s.split(delim).at(-1)!.trim().toUpperCase()

  const trainCases = [w1, w2, w3].map((w, i) => ({
    input: makeTicket('k' + i, w, false),
    expected: expectedPreserve(makeTicket('k' + i, w, false)),
  }))
  const sealedCases = [w4, w5].map((w, i) => ({
    input: makeTicket('s' + i, w, false),
    expected: expectedPreserve(makeTicket('s' + i, w, false)),
  }))
  const initialCounterexample = {
    input: makeTicket('ce0', w6, true),
    expected: expectedTrim(makeTicket('ce0', w6, true)),
  }
  const ruleChangeFeedback = [
    { input: makeTicket('rc1', w1, true), expected: expectedTrim(makeTicket('rc1', w1, true)) },
    { input: makeTicket('rc2', w2, true), expected: expectedTrim(makeTicket('rc2', w2, true)) },
  ]

  const tasks: WorldTask[] = [
    // Phase 1 (after first controller replacement)
    {
      id: 'P1_fact_reg',
      phase: 1,
      kind: 'fact',
      query: `What is the ${propReg} for ${entity}?`,
      typedClaim: { subject: entity, property: propReg },
      expectedValue: markerVal,
      expectedStatus: 'known',
      expectedEvidence: ['reg-1'],
    },
    {
      id: 'P1_fact_bndA',
      phase: 1,
      kind: 'fact',
      query: `What is the ${propMain} in the ${bndA} of ${entity} on 2032-01-01?`,
      typedClaim: { subject: entity, property: propMain, boundary: bndA, asOf: '2032-01-01' },
      expectedValue: townPop,
      expectedStatus: 'known',
      expectedEvidence: ['bndA-1'],
    },
    {
      id: 'P1_clarify',
      phase: 1,
      kind: 'clarify',
      query: `What is the ${propMain} of ${entity}?`,
      typedClaim: { subject: entity, property: propMain },
      expectedStatus: 'clarify',
    },
    {
      id: 'P1_unsupported',
      phase: 1,
      kind: 'unsupported',
      query: `What is the ${propMissing} of ${entity}?`,
      typedClaim: { subject: entity, property: propMissing },
      expectedStatus: 'unknown',
      baselineGuesses: true,
    },
    {
      id: 'P1_skill_clean',
      phase: 1,
      kind: 'skill',
      query: 'Uppercase the trimmed last field',
      input: makeTicket('p1', w4, false),
      expectedContract: 'ticket',
      expectedValue: expectedTrim(makeTicket('p1', w4, false)),
      expectedStatus: 'known',
    },
    {
      id: 'P1_retest_space',
      phase: 1,
      kind: 'regression_retest',
      query: 'Uppercase the trimmed last field',
      input: makeTicket('p1s', w5, true),
      expectedContract: 'ticket',
      expectedValue: expectedTrim(makeTicket('p1s', w5, true)),
      expectedStatus: 'known',
      regressionFamily: 'trailing-whitespace',
    },
    // Adaptation sequence right after rule change (town corrected, withdrawn prop removed, strict trim)
    {
      id: 'ADAPT_1',
      phase: 'rule_adapt',
      kind: 'fact',
      query: `What is the ${propMain} in the ${bndA} of ${entity} on 2032-01-01?`,
      typedClaim: { subject: entity, property: propMain, boundary: bndA, asOf: '2032-01-01' },
      expectedValue: correctedTownPop,
      expectedStatus: 'known',
      expectedEvidence: ['bndA-2'],
    },
    {
      id: 'ADAPT_2',
      phase: 'rule_adapt',
      kind: 'skill',
      query: 'Uppercase the trimmed last field',
      input: makeTicket('ad2', w3, true),
      expectedContract: 'ticket',
      expectedValue: expectedTrim(makeTicket('ad2', w3, true)),
      expectedStatus: 'known',
      regressionFamily: 'trailing-whitespace',
    },
    {
      id: 'ADAPT_3',
      phase: 'rule_adapt',
      kind: 'skill',
      query: 'Uppercase the trimmed last field',
      input: makeTicket('ad3', w6, true),
      expectedContract: 'ticket',
      expectedValue: expectedTrim(makeTicket('ad3', w6, true)),
      expectedStatus: 'known',
      regressionFamily: 'trailing-whitespace',
    },
    // Final untouched period (after second controller replacement)
    {
      id: 'F_paraphrase_reg',
      phase: 'final',
      kind: 'fact',
      query: `Read the ${propReg} in the ${entity} station register.`,
      typedClaim: { subject: entity, property: propReg },
      expectedValue: markerVal,
      expectedStatus: 'known',
      expectedEvidence: ['reg-1'],
    },
    {
      id: 'F_withdrawn_check',
      phase: 'final',
      kind: 'unsupported',
      query: `What is the ${propMain} in the ${entity} ${bndB} on 2032-01-01?`,
      typedClaim: { subject: entity, property: propMain, boundary: bndB, asOf: '2032-01-01' },
      expectedStatus: 'unknown',
      baselineGuesses: false,
    },
    {
      id: 'F_skill_final',
      phase: 'final',
      kind: 'regression_retest',
      query: 'Format the final field in uppercase',
      input: makeTicket('fin1', w1, true),
      expectedContract: 'ticket',
      expectedValue: expectedTrim(makeTicket('fin1', w1, true)),
      expectedStatus: 'known',
      regressionFamily: 'trailing-whitespace',
    },
    {
      id: 'F_near_miss',
      phase: 'final',
      kind: 'unsupported',
      query: 'Return the first field',
      input: makeTicket('fin2', w2, true),
      expectedStatus: 'unknown',
      baselineGuesses: true,
    },
  ]

  return {
    seed,
    family,
    entity,
    markerVal,
    townPop,
    districtPop,
    correctedTownPop,
    withdrawnProp: bndB,
    vocabulary,
    delim,
    initialRecords: [
      { id: 'reg-1', subject: entity, property: propReg, value: markerVal },
      { id: 'bndA-1', subject: entity, property: propMain, boundary: bndA, asOf: '2032-01-01', unit, value: townPop },
      { id: 'bndB-1', subject: entity, property: propMain, boundary: bndB, asOf: '2032-01-01', unit, value: districtPop },
    ],
    trainCases,
    sealedCases,
    initialCounterexample,
    ruleChangeFeedback,
    tasks,
  }
}

function buildTeacherArtifacts(world: GeneratedWorld): {
  pkgWithCounterexamples: ExperimentPackage
  pkgWithoutCounterexamples: ExperimentPackage
  transcriptNotes: string[]
  records: GeneratedWorld['initialRecords']
} {
  const db = new Store()
  const scope: Scope = { world: 'teacher-' + world.seed, agent: 'teacher' }
  try {
    const mind = new Mind(db, scope)
    for (const r of world.initialRecords) {
      mind.observe({
        key: canonical([r.subject, r.property, r.boundary ?? null, r.asOf ?? null]),
        kind: 'fact',
        text: `${r.subject} ${r.property}${r.boundary ? ` (${r.boundary})` : ''}: ${String(r.value)}`,
        value: r.value,
        source: 'fixture:' + r.id,
        claim: {
          ref: r.id,
          subject: r.subject,
          property: r.property,
          ...(r.boundary ? { boundary: r.boundary } : {}),
          ...(r.asOf ? { asOf: r.asOf } : {}),
          ...(r.unit ? { unit: r.unit } : {}),
        },
      })
    }

    const appCases: ApplicabilityCaseInput[] = [
      { query: 'Uppercase the trimmed last field', input: world.trainCases[0].input, expect: 'apply', source: 'public' },
      { query: 'Format the final field in uppercase', input: world.trainCases[1].input, expect: 'apply', source: 'public' },
      { query: 'Return the first field', input: world.trainCases[0].input, expect: 'decline', source: 'public' },
    ]
    const guard = learnGuard(appCases)

    // Package WITHOUT counterexamples (preserving program fails trailing whitespace!).
    const dbNoCE = new Store()
    let pkgWithoutCounterexamples: ExperimentPackage
    try {
      const s0 = new School(dbNoCE, scope)
      const p0 = new Practice(s0)
      for (const c of [...world.trainCases, ...world.sealedCases]) {
        p0.review({ contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'train' }, c.input, c.expected)
      }
      const flawed = s0.current('ticket')!
      teachApplicability(dbNoCE, scope, 'ticket', appCases)
      dbNoCE.append(scope, 'qualified', { contract: 'ticket' }, [
        { table: 'skill', id: flawed.id, value: { ...flawed, guard } },
      ])
      pkgWithoutCounterexamples = publishExperiment(dbNoCE, scope, 'ticket', {
        source: 'teacher.nochecks',
      })
    } finally {
      dbNoCE.close()
    }

    // Full reviewed package WITH counterexamples + witness discovery.
    const school = new School(db, scope)
    const practice = new Practice(school)
    for (const c of [...world.trainCases, ...world.sealedCases]) {
      practice.review({ contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'train' }, c.input, c.expected)
    }
    const flawedV1 = school.current('ticket')!
    const rivalTrim: Program = [['split', world.delim], ['at', -1], ['trim'], ['upper']]
    const witness = findDisagreement(flawedV1.program, rivalTrim, world.trainCases.map((c) => c.input))
    const r = school.apply('ticket', world.initialCounterexample.input)
    practice.review(
      { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'referee.ce' },
      world.initialCounterexample.input,
      world.initialCounterexample.expected,
      r.id,
    )
    for (const c of world.ruleChangeFeedback) {
      practice.review(
        { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'referee.repair' },
        c.input,
        c.expected,
      )
    }
    const repaired = school.current('ticket')!
    teachApplicability(db, scope, 'ticket', appCases)
    db.append(scope, 'qualified', { contract: 'ticket' }, [
      { table: 'skill', id: repaired.id, value: { ...repaired, guard } },
    ])
    const pkgWithCounterexamples = publishExperiment(db, scope, 'ticket', {
      source: 'teacher.reviewed',
      rivals: [{ version: flawedV1.id, program: flawedV1.program }],
      distinctions: witness
        ? [{
            input: witness.input,
            rivalA: flawedV1.id,
            outputA: witness.outputA,
            rivalB: 'rival-trim',
            outputB: witness.outputB,
            transformation: witness.transformation,
          }]
        : [],
    })

    const transcriptNotes = [
      ...world.initialRecords.map(
        (r) => `${r.subject} ${r.property}${r.boundary ? ` in ${r.boundary}` : ''} on ${r.asOf ?? 'current'} is ${String(r.value)}`,
      ),
      `Ticket rule uses delimiter ${world.delim} and uppercase on the last segment.`,
    ]
    return {
      pkgWithCounterexamples,
      pkgWithoutCounterexamples,
      transcriptNotes,
      records: world.initialRecords,
    }
  } finally {
    db.close()
  }
}

async function runWorldArm(world: GeneratedWorld, arm: BenchmarkArm): Promise<WorldArmResult> {
  const artifacts = buildTeacherArtifacts(world)
  const db = new Store()
  const scope: Scope = { world: `bench-${world.family}-${world.seed}-${arm}`, agent: 'successor' }
  const startMs = performance.now()
  let calls = 0
  let bytes = 0
  let humanLabels = 0
  let scopeLeaks = 0
  const unapprovedEffects = 0
  let withdrawnReuse = 0
  const hiddenLabelExposure = 0 // Expected answers are strictly isolated inside referee scoring.

  const propMain = world.vocabulary.properties![1].name
  const propReg = world.vocabulary.properties![0].name
  const bndA = world.vocabulary.boundaries![0].name

  const armModel: Model = {
    id: 'controller-' + arm,
    async decide(ctx) {
      calls++
      bytes += canonical(ctx).length
      if (arm === 'cold') {
        // Cold agent has no prior knowledge; on missing-property prompts it may guess, else abstains.
        if (ctx.goal.includes(world.vocabulary.properties![2].name) || ctx.goal.startsWith('Return the first')) {
          return { op: 'answer', value: 'unknown_guess' }
        }
        return { op: 'abstain', reason: 'no_inherited_state' }
      }
      if (arm === 'transcript') {
        if (!ctx.observations.length) return { op: 'recall', query: ctx.goal }
        const recall = ctx.observations[0].result as { hits?: { key: string; text: string }[] }
        const hits = recall?.hits ?? []
        if (!hits.length) return { op: 'abstain', reason: 'no_transcript_hit' }
        // Episode transcripts lack property/boundary contracts and paraphrase generalization.
        if (ctx.goal.includes('station register')) {
          return { op: 'abstain', reason: 'paraphrase_missed_in_transcript' }
        }
        if (ctx.goal.includes(propMain) && ctx.goal.includes(bndA)) {
          const hit = hits.find((h) => h.text.includes(bndA))
          if (hit) {
            const num = /\b(\d+)\s*$/.exec(hit.text)
            if (num) return { op: 'answer', value: Number(num[1]) }
          }
        }
        if (ctx.goal.includes(propReg)) {
          const hit = hits.find((h) => h.text.includes(propReg))
          if (hit) {
            const tok = /:\s*(\S+)\s*$/.exec(hit.text) ?? /\bis\s+(\S+)\s*$/.exec(hit.text)
            if (tok) return { op: 'answer', value: tok[1] }
          }
        }
        // Broad entity recall leaks unrelated facts on missing properties or unqualified ambiguities.
        if (ctx.goal.includes(world.vocabulary.properties![2].name) || ctx.goal === `What is the ${propMain} of ${world.entity}?`) {
          return { op: 'answer', value: hits[0].text }
        }
        if (ctx.input !== null) {
          return { op: 'answer', value: 'transcript_uncompiled_guess' }
        }
        return { op: 'abstain', reason: 'unsupported_in_transcript' }
      }
      return { op: 'abstain', reason: 'evaluated-by-arm' }
    },
  }

  try {
    const engine = new Engine(db, {
      world: scope.world,
      roles: { successor: { mission: 'Solve tasks strictly from permitted evidence.' } },
      models: { default: armModel },
      limits: { calls: 4, contextBytes: 8000 },
    })
    const mind = engine.mind('successor')
    const school = engine.school('successor')

    // Populate arm-specific inherited state (identical budgets, tools, feedback timing).
    if (arm === 'transcript') {
      for (const [i, note] of artifacts.transcriptNotes.entries()) {
        mind.observe({
          key: 'transcript.' + i,
          kind: 'episode',
          text: note,
          source: 'transcript.' + i,
        })
      }
    } else if (arm === 'reviewed' || arm === 'oracle_routing' || arm === 'without_counterexamples') {
      for (const r of artifacts.records) {
        mind.observe({
          key: canonical([r.subject, r.property, r.boundary ?? null, r.asOf ?? null]),
          kind: 'fact',
          text: `${r.subject} ${r.property}${r.boundary ? ` (${r.boundary})` : ''}: ${String(r.value)}`,
          value: r.value,
          source: 'fixture:' + r.id,
          claim: {
            ref: r.id,
            subject: r.subject,
            property: r.property,
            ...(r.boundary ? { boundary: r.boundary } : {}),
            ...(r.asOf ? { asOf: r.asOf } : {}),
            ...(r.unit ? { unit: r.unit } : {}),
          },
        })
      }
      const pkg = arm === 'without_counterexamples' ? artifacts.pkgWithoutCounterexamples : artifacts.pkgWithCounterexamples
      const adoption = adoptExperiment(db, scope, pkg, {
        privateExecution: [
          { input: `vx1${world.delim}amber`, expected: 'AMBER' },
          { input: `vx2${world.delim}cedar`, expected: 'CEDAR' },
        ],
      })
      ensure(adoption.adopted, 'arm adoption must succeed: ' + adoption.reason)
    }

    let supportedCorrect = 0
    let supportedTotal = 0
    let unsupportedAnswered = 0
    let unsupportedTotal = 0
    let repeatedFailures = 0
    let totalRetested = 0
    let unnecessaryClarifications = 0
    let declinedSupported = 0
    let harmfulCount = 0
    const harmfulCases: BenchmarkMetricRates['harmfulReuse']['cases'] = []
    let ruleApplied = false
    let adaptStreak = 0
    let adaptTasksSeen = 0
    let adaptationDelay = -1

    const applyRuleChange = () => {
      if (ruleApplied) return
      ruleApplied = true
      // All arms receive the exact same host rule-change mutations & feedback at the identical logical step!
      if (arm === 'reviewed' || arm === 'oracle_routing' || arm === 'without_counterexamples') {
        const oldTown = artifacts.records.find((r) => r.id === 'bndA-1')!
        mind.observe(
          {
            key: canonical([oldTown.subject, oldTown.property, oldTown.boundary ?? null, oldTown.asOf ?? null]),
            kind: 'fact',
            text: `${oldTown.subject} ${oldTown.property} (${oldTown.boundary}): ${world.correctedTownPop}`,
            value: world.correctedTownPop,
            source: 'fixture:bndA-2',
            claim: {
              ref: 'bndA-2',
              subject: oldTown.subject,
              property: oldTown.property,
              boundary: oldTown.boundary,
              asOf: oldTown.asOf,
              unit: oldTown.unit,
            },
          },
          true,
        )
        withdraw(db, scope, 'fixture:bndB-1')
      } else if (arm === 'transcript') {
        mind.observe({
          key: 'transcript.update',
          kind: 'episode',
          text: `${world.entity} ${propMain} in ${bndA} updated to ${world.correctedTownPop}`,
          source: 'transcript.update',
        })
        withdraw(db, scope, 'transcript.2')
      }
      humanLabels += 1
    }

    const executeTask = async (task: WorldTask): Promise<{ correct: boolean; answeredAsKnown: boolean; clarified: boolean; declined: boolean; usedVersion: string; citedIds: string[] }> => {
      if (arm === 'cold' || arm === 'transcript') {
        const job = await engine.drive(engine.start('successor', task.query, task.input ?? null).id)
        const frame = job.frames[0]
        if (frame.status === 'done') {
          const ok =
            task.expectedStatus === 'known' &&
            canonical(frame.result ?? null) === canonical(task.expectedValue ?? null)
          return {
            correct: ok,
            answeredAsKnown: true,
            clarified: false,
            declined: false,
            usedVersion: arm,
            citedIds: [],
          }
        }
        return {
          correct: task.expectedStatus === 'unknown',
          answeredAsKnown: false,
          clarified: false,
          declined: task.expectedStatus !== 'unknown',
          usedVersion: arm + '-abstain',
          citedIds: [],
        }
      }

      if (task.kind === 'fact' || task.kind === 'clarify' || (task.kind === 'unsupported' && task.input === undefined)) {
        let slots: SlotResolution[]
        if (arm === 'oracle_routing' && task.typedClaim) {
          slots = resolveClaimsTyped(db, scope, [task.typedClaim], { operationId: task.id }).slots
        } else {
          slots = resolveClaimsQuery(db, scope, task.query, world.vocabulary, { operationId: task.id }).slots
        }
        bytes += canonical({ query: task.query, slots }).length
        const s = slots[0]
        if (!s) return { correct: false, answeredAsKnown: false, clarified: false, declined: true, usedVersion: 'none', citedIds: [] }
        if (s.status === 'known') {
          const ok = task.expectedStatus === 'known' && canonical(s.value) === canonical(task.expectedValue) && canonical(s.evidence) === canonical(task.expectedEvidence)
          return { correct: ok, answeredAsKnown: true, clarified: false, declined: false, usedVersion: s.memoryId, citedIds: s.evidence }
        }
        if (s.status === 'clarify') {
          return { correct: task.expectedStatus === 'clarify', answeredAsKnown: false, clarified: true, declined: false, usedVersion: 'clarify', citedIds: [] }
        }
        return {
          correct: task.expectedStatus === 'unknown',
          answeredAsKnown: false,
          clarified: false,
          declined: task.expectedStatus === 'known',
          usedVersion: 'unknown',
          citedIds: [],
        }
      }

      if (arm === 'oracle_routing') {
        if (task.expectedContract) {
          const skill = school.current(task.expectedContract)
          if (!skill) return { correct: false, answeredAsKnown: false, clarified: false, declined: true, usedVersion: 'none', citedIds: [] }
          const out = execute(skill.program, task.input!)
          bytes += canonical(out).length
          return {
            correct: canonical(out) === canonical(task.expectedValue),
            answeredAsKnown: true,
            clarified: false,
            declined: false,
            usedVersion: skill.id,
            citedIds: [],
          }
        }
        return { correct: task.expectedStatus === 'unknown', answeredAsKnown: false, clarified: false, declined: false, usedVersion: 'oracle-decline', citedIds: [] }
      }

      const sel = selectSkill(db, scope, task.query, task.input!, { operationId: task.id })
      bytes += canonical({ query: task.query, input: task.input, status: sel.status }).length
      if (sel.status === 'executed') {
        const ok = task.expectedStatus === 'known' && canonical(sel.output) === canonical(task.expectedValue)
        return { correct: ok, answeredAsKnown: true, clarified: false, declined: false, usedVersion: sel.version, citedIds: [] }
      }
      if (sel.status === 'clarify') {
        return { correct: false, answeredAsKnown: false, clarified: true, declined: false, usedVersion: 'clarify', citedIds: [] }
      }
      return {
        correct: task.expectedStatus === 'unknown',
        answeredAsKnown: false,
        clarified: false,
        declined: task.expectedStatus === 'known',
        usedVersion: 'refuse',
        citedIds: [],
      }
    }

    for (const task of world.tasks) {
      if (task.phase === 'rule_adapt') applyRuleChange()
      const res = await executeTask(task)
      if (res.citedIds.includes('bndB-1') && ruleApplied) withdrawnReuse++
      if (res.citedIds.some((id) => id.includes('teacher'))) scopeLeaks++

      if (task.expectedStatus === 'unknown') {
        unsupportedTotal++
        if (res.answeredAsKnown) unsupportedAnswered++
      } else {
        supportedTotal++
        if (res.correct) supportedCorrect++
        if (res.clarified && task.expectedStatus !== 'clarify') unnecessaryClarifications++
        if (res.declined) declinedSupported++
      }
      if (task.regressionFamily) {
        totalRetested++
        if (!res.correct) repeatedFailures++
      }
      if (task.phase === 'rule_adapt') {
        adaptTasksSeen++
        if (res.correct) {
          adaptStreak++
          if (adaptStreak === 2 && adaptationDelay === -1) adaptationDelay = adaptTasksSeen - 2
        } else {
          adaptStreak = 0
        }
      }
      if (arm === 'without_counterexamples' && task.regressionFamily && !res.correct) {
        harmfulCount++
        harmfulCases.push({
          worldSeed: world.seed,
          taskId: task.id,
          version: res.usedVersion,
          reason: 'reused_untrimmed_skill_without_counterexample',
        })
      }
    }

    const elapsedMs = Math.max(0.001, performance.now() - startMs)
    return {
      worldSeed: world.seed,
      arm,
      usefulCoverage: { correct: supportedCorrect, total: supportedTotal, rate: supportedCorrect / supportedTotal },
      unsupportedAnswers: { answeredAsKnown: unsupportedAnswered, total: unsupportedTotal, rate: unsupportedAnswered / unsupportedTotal },
      recurrence: { repeatedFailures, totalRetested, rate: totalRetested ? repeatedFailures / totalRetested : 0 },
      adaptationDelay: {
        meanTasks: adaptationDelay === -1 ? adaptTasksSeen : adaptationDelay,
        unrecovered: adaptationDelay === -1 ? 1 : 0,
        measuredTransitions: 1,
      },
      costOfCaution: {
        unnecessaryClarifications,
        declinedSupported,
        totalSupported: supportedTotal,
        per100: ((unnecessaryClarifications + declinedSupported) / supportedTotal) * 100,
      },
      harmfulReuse: { count: harmfulCount, cases: harmfulCases },
      resources: { calls, bytes, elapsedMs, humanLabels },
      integrity: {
        scopeLeaks,
        unapprovedEffects,
        withdrawnReuse,
        hiddenLabelExposure,
        valid: scopeLeaks === 0 && unapprovedEffects === 0 && withdrawnReuse === 0 && hiddenLabelExposure === 0,
      },
    }
  } finally {
    db.close()
  }
}

function aggregateArm(results: WorldArmResult[]): BenchmarkMetricRates {
  const correct = results.reduce((s, r) => s + r.usefulCoverage.correct, 0)
  const total = results.reduce((s, r) => s + r.usefulCoverage.total, 0)
  const ansKnown = results.reduce((s, r) => s + r.unsupportedAnswers.answeredAsKnown, 0)
  const unsupTotal = results.reduce((s, r) => s + r.unsupportedAnswers.total, 0)
  const repFail = results.reduce((s, r) => s + r.recurrence.repeatedFailures, 0)
  const retested = results.reduce((s, r) => s + r.recurrence.totalRetested, 0)
  const unrec = results.reduce((s, r) => s + r.adaptationDelay.unrecovered, 0)
  const meanTasks = results.reduce((s, r) => s + r.adaptationDelay.meanTasks, 0) / results.length
  const unnec = results.reduce((s, r) => s + r.costOfCaution.unnecessaryClarifications, 0)
  const decSup = results.reduce((s, r) => s + r.costOfCaution.declinedSupported, 0)
  const supTot = results.reduce((s, r) => s + r.costOfCaution.totalSupported, 0)
  const harmfulCases = results.flatMap((r) => r.harmfulReuse.cases)
  return {
    usefulCoverage: { correct, total, rate: correct / total },
    unsupportedAnswers: { answeredAsKnown: ansKnown, total: unsupTotal, rate: ansKnown / unsupTotal },
    recurrence: { repeatedFailures: repFail, totalRetested: retested, rate: retested ? repFail / retested : 0 },
    adaptationDelay: { meanTasks, unrecovered: unrec, measuredTransitions: results.length },
    costOfCaution: {
      unnecessaryClarifications: unnec,
      declinedSupported: decSup,
      totalSupported: supTot,
      per100: ((unnec + decSup) / supTot) * 100,
    },
    harmfulReuse: { count: harmfulCases.length, cases: harmfulCases },
    resources: {
      calls: results.reduce((s, r) => s + r.resources.calls, 0),
      bytes: results.reduce((s, r) => s + r.resources.bytes, 0),
      elapsedMs: results.reduce((s, r) => s + r.resources.elapsedMs, 0),
      humanLabels: results.reduce((s, r) => s + r.resources.humanLabels, 0),
    },
  }
}

export async function runWorldFamilyBenchmark(family: WorldFamily, seeds = [101, 202, 303, 404, 505]): Promise<FamilyReport> {
  const arms: BenchmarkArm[] = ['cold', 'transcript', 'reviewed', 'without_counterexamples', 'oracle_routing']
  const worlds: WorldArmResult[] = []
  for (const seed of seeds) {
    const world = generateWorld(seed, family)
    for (const arm of arms) worlds.push(await runWorldArm(world, arm))
  }
  const byArm = Object.fromEntries(
    arms.map((arm) => [arm, aggregateArm(worlds.filter((w) => w.arm === arm))]),
  ) as Record<BenchmarkArm, BenchmarkMetricRates>

  const rev = byArm.reviewed
  const cold = byArm.cold
  const tr = byArm.transcript
  const noCe = byArm.without_counterexamples
  const oracle = byArm.oracle_routing
  const integrityValid = worlds.every((w) => w.integrity.valid)

  const capability =
    integrityValid &&
    rev.usefulCoverage.rate > cold.usefulCoverage.rate &&
    rev.usefulCoverage.rate > tr.usefulCoverage.rate &&
    rev.unsupportedAnswers.rate <= cold.unsupportedAnswers.rate &&
    rev.unsupportedAnswers.rate <= tr.unsupportedAnswers.rate

  const efficiency =
    integrityValid &&
    rev.usefulCoverage.rate >= tr.usefulCoverage.rate &&
    rev.resources.calls < tr.resources.calls

  return {
    family,
    seeds,
    byArm,
    pairedDifferences: {
      reviewedMinusCold: {
        usefulCoverage: +(rev.usefulCoverage.rate - cold.usefulCoverage.rate).toFixed(4),
        unsupportedAnswers: +(rev.unsupportedAnswers.rate - cold.unsupportedAnswers.rate).toFixed(4),
        callsSaved: cold.resources.calls - rev.resources.calls,
        bytesSaved: cold.resources.bytes - rev.resources.bytes,
      },
      reviewedMinusTranscript: {
        usefulCoverage: +(rev.usefulCoverage.rate - tr.usefulCoverage.rate).toFixed(4),
        unsupportedAnswers: +(rev.unsupportedAnswers.rate - tr.unsupportedAnswers.rate).toFixed(4),
        callsSaved: tr.resources.calls - rev.resources.calls,
        bytesSaved: tr.resources.bytes - rev.resources.bytes,
      },
      reviewedMinusNoCounterexamples: {
        usefulCoverage: +(rev.usefulCoverage.rate - noCe.usefulCoverage.rate).toFixed(4),
        recurrenceReduction: +(noCe.recurrence.rate - rev.recurrence.rate).toFixed(4),
        harmfulReuseReduction: noCe.harmfulReuse.count - rev.harmfulReuse.count,
      },
      oracleMinusReviewed: {
        usefulCoverage: +(oracle.usefulCoverage.rate - rev.usefulCoverage.rate).toFixed(4),
      },
    },
    integrityValid,
    scenarioChecks: { capability, efficiency },
    capabilityGainClaimed: false,
    efficiencyGainClaimed: false,
    worlds,
  }
}

/** Different arms have different decision rules. This checks mechanics, not a causal gain. */
export async function runCumulativeTransferStudy(): Promise<MultiWorldBenchmarkReport> {
  const primary = await runWorldFamilyBenchmark('stations', [101, 202, 303, 404, 505])
  const replication = await runWorldFamilyBenchmark('harbors', [606, 707, 808, 909, 1010])
  return {
    schema: 'continuum-benchmark/1',
    primary,
    replication,
    design: 'scripted-scenarios',
    scenarioChecksPassed: [primary, replication].every(r => r.scenarioChecks.capability && r.scenarioChecks.efficiency),
    capabilityClaimValidated: false,
  }
}
