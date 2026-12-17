import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canonical, compact, ensure, equal, ident, sha, str } from './store.ts'
import type { Scope, Store, Value } from './store.ts'
import { execute, fingerprint, opSet, validate } from './intent.ts'
import type { Op, Pair, Program } from './intent.ts'
import { School } from './learn.ts'
import type { Skill, SkillGuard } from './learn.ts'
import { isWithdrawn, blocked } from './lineage.ts'
import {
  casesApplicability,
  evaluateApplicability,
  learnGuard,
  teachApplicability,
} from './applicability.ts'
import type { ApplicabilityCaseInput } from './applicability.ts'

export type ExperimentManifest = {
  format: 'experiment/1'
  id: string
  interpreter: 'intent/1'
  createdAt: number
  origin: { world: string; agent: string; source: string }
  handling: { syntheticOnly: boolean; maxBytes: number; maxFuel: number; maxOps: number }
  requiredOps: string[]
  checkers: string[]
  digests: {
    question: string
    methods: string
    experiments: string
    limits: string
  }
  digest: string
}

export type ExperimentQuestion = {
  contract: string
  description: string
  inputShape: string
  outputShape: string
  positiveCases: Pair[]
  applicability: ApplicabilityCaseInput[]
  units?: string
  boundaries?: string[]
  ambiguityBehavior: 'clarify' | 'abstain'
}

export type ExperimentMethod = {
  role: 'candidate' | 'rival'
  version: string
  program: Program
  hash: string
  guard?: SkillGuard
  cost: { bytes: number; ops: number }
  semantics: 'intent/1'
}

export type ExperimentMethods = {
  candidate: ExperimentMethod
  rivals: ExperimentMethod[]
}

export type ExperimentWitnesses = {
  publicWitnesses: { kind: 'execution' | 'counterexample' | 'distinction'; input: Value; expected?: Value; note?: string }[]
  counterexamples: { input: Value; expected: Value; defeatedVersion?: string; source: string }[]
  distinctions: { input: Value; rivalA: string; outputA: Value; rivalB: string; outputB: Value; transformation: string }[]
  checkerSpecs: { name: string; mode: 'pure' }[]
  provenance: { source: string; parentHash: string | null }
}

export type ExperimentPackage = {
  manifest: ExperimentManifest
  question: ExperimentQuestion
  methods: ExperimentMethods
  experiments: ExperimentWitnesses
  limits: string
}

function collectOps(program: Program, acc = new Set<string>()): Set<string> {
  for (const op of program) {
    acc.add(op[0])
    if (op[0] === 'map') collectOps(op[1], acc)
    else if (op[0] === 'if') {
      collectOps(op[2], acc)
      collectOps(op[3], acc)
    } else if (op[0] === 'record') {
      for (const sub of Object.values(op[1])) collectOps(sub, acc)
    }
  }
  return acc
}

function countOps(program: Program): number {
  let count = 0
  for (const op of program as Op[]) {
    count++
    if (op[0] === 'map') count += countOps(op[1])
    else if (op[0] === 'if') count += countOps(op[2]) + countOps(op[3])
    else if (op[0] === 'record') {
      for (const sub of Object.values(op[1])) count += countOps(sub)
    }
  }
  return count
}

function inferShape(v: Value): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return '[' + [...new Set(v.map(inferShape))].sort().join('|') + ']'
  if (typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => k + ':' + inferShape(v[k])).join(',') + '}'
  }
  return typeof v
}

/** Build an experiment/1 publication strictly by inclusion from public approved artifacts. */
export function publishExperiment(
  db: Store,
  scope: Scope,
  contract: string,
  options: {
    source: string
    rivals?: { version: string; program: Program; guard?: SkillGuard }[]
    distinctions?: ExperimentWitnesses['distinctions']
    extraLimits?: string[]
    ambiguityBehavior?: 'clarify' | 'abstain'
    units?: string
    boundaries?: string[]
    syntheticOnly?: boolean
  },
): ExperimentPackage {
  ident(contract)
  const source = str(options.source, 200)
  ensure(!isWithdrawn(db, scope, source), 'withdrawn publication source')
  const school = new School(db, scope)
  const active = school.current(contract)
  ensure(active && !blocked(db, scope, 'skill', active.id), 'active verified skill required')
  validate(active.program)

  // Include ONLY public training and verified counterexamples, NEVER unused or private sealed exams.
  const allCases = school.cases(contract)
  const publicTrain = allCases
    .filter((c) => c.split === 'train')
    .map(({ input, expected }) => ({ input, expected }))
  const counterexamples = allCases
    .filter((c) => c.split === 'regression')
    .map((c) => ({
      input: c.input,
      expected: c.expected,
      defeatedVersion: active.parent ?? undefined,
      source: c.source,
    }))
  ensure(publicTrain.length > 0, 'public positive examples required')

  const applicabilityRaw = casesApplicability(db, scope, contract).filter((c) => c.split === 'train')
  const applicability: ApplicabilityCaseInput[] = applicabilityRaw.map((c) => ({
    id: c.id,
    query: c.query,
    input: c.input,
    expect: c.expect,
    ...(c.askFor ? { askFor: c.askFor } : {}),
    ...(c.alternatives ? { alternatives: c.alternatives } : {}),
    source: c.source,
    split: 'train',
  }))

  const guard = active.guard ?? (applicability.length ? learnGuard(applicability) : undefined)
  const candidateMethod: ExperimentMethod = {
    role: 'candidate',
    version: active.id,
    program: active.program,
    hash: fingerprint(active.program),
    ...(guard ? { guard } : {}),
    cost: { bytes: compact(active.program).length, ops: countOps(active.program) },
    semantics: 'intent/1',
  }

  const rivals: ExperimentMethod[] = (options.rivals ?? []).map((r) => {
    validate(r.program)
    return {
      role: 'rival',
      version: str(r.version, 100),
      program: r.program,
      hash: fingerprint(r.program),
      ...(r.guard ? { guard: r.guard } : {}),
      cost: { bytes: compact(r.program).length, ops: countOps(r.program) },
      semantics: 'intent/1',
    }
  })

  // Also include quarantined historical versions for this contract as explicit defeated rivals if not already present.
  const allSkills = db.byContract<Skill>(scope, 'skill', contract)
  for (const s of allSkills) {
    if (s.id === active.id || rivals.some((r) => r.hash === s.hash)) continue
    if (blocked(db, scope, 'skill', s.id)) continue
    rivals.push({
      role: 'rival',
      version: s.id,
      program: s.program,
      hash: s.hash,
      ...(s.guard ? { guard: s.guard } : {}),
      cost: { bytes: compact(s.program).length, ops: countOps(s.program) },
      semantics: 'intent/1',
    })
  }

  const requiredSet = new Set<string>()
  collectOps(candidateMethod.program, requiredSet)
  for (const r of rivals) collectOps(r.program, requiredSet)
  const requiredOps = [...requiredSet].sort()

  const question: ExperimentQuestion = {
    contract,
    description: active.description,
    inputShape: inferShape(publicTrain[0].input),
    outputShape: inferShape(publicTrain[0].expected),
    positiveCases: publicTrain,
    applicability,
    ...(options.units ? { units: options.units } : {}),
    ...(options.boundaries?.length ? { boundaries: options.boundaries } : {}),
    ambiguityBehavior: options.ambiguityBehavior ?? 'clarify',
  }
  const methods: ExperimentMethods = { candidate: candidateMethod, rivals }
  const experiments: ExperimentWitnesses = {
    publicWitnesses: [
      ...publicTrain.map((p) => ({ kind: 'execution' as const, input: p.input, expected: p.expected })),
      ...counterexamples.map((c) => ({ kind: 'counterexample' as const, input: c.input, expected: c.expected })),
    ],
    counterexamples,
    distinctions: options.distinctions ?? [],
    checkerSpecs: [
      { name: 'intent-eval/1', mode: 'pure' },
      { name: 'applicability-exam/1', mode: 'pure' },
    ],
    provenance: { source, parentHash: active.parent },
  }

  const limitLines = [
    `# Limits for ${contract}`,
    '',
    `- Candidate version: \`${candidateMethod.version}\` (hash \`${candidateMethod.hash.slice(0, 12)}\`)`,
    `- Required Intent operations: ${requiredOps.join(', ') || 'none'}`,
    `- Retained public counterexamples: ${counterexamples.length}`,
    `- Ambiguity behavior: ${question.ambiguityBehavior}`,
    '- Refuses execution when any required operation is unavailable or applicability fails.',
    '- Private approvals, active jobs, credentials, conversations and sealed final exams are excluded.',
    ...(options.extraLimits ?? []).map((l) => `- ${l}`),
  ]
  const limits = limitLines.join('\n') + '\n'

  const digests = {
    question: sha(canonical(question)),
    methods: sha(canonical(methods)),
    experiments: sha(canonical(experiments)),
    limits: sha(limits),
  }
  const manifestBody = {
    format: 'experiment/1' as const,
    id: sha(canonical([scope.world, scope.agent, contract, digests])),
    interpreter: 'intent/1' as const,
    createdAt: db.clock(),
    origin: { world: scope.world, agent: scope.agent, source },
    handling: { syntheticOnly: options.syntheticOnly ?? true, maxBytes: 65536, maxFuel: 1024, maxOps: 16 },
    requiredOps,
    checkers: experiments.checkerSpecs.map((c) => c.name),
    digests,
  }
  const manifest: ExperimentManifest = {
    ...manifestBody,
    digest: sha(canonical(manifestBody)),
  }
  return { manifest, question, methods, experiments, limits }
}

/** Write an experiment/1 package as five inspectable files in a directory. */
export function writeExperimentDir(dir: string, pkg: ExperimentPackage) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(pkg.manifest, null, 2) + '\n', 'utf8')
  writeFileSync(join(dir, 'question.json'), JSON.stringify(pkg.question, null, 2) + '\n', 'utf8')
  writeFileSync(join(dir, 'methods.json'), JSON.stringify(pkg.methods, null, 2) + '\n', 'utf8')
  writeFileSync(join(dir, 'experiments.json'), JSON.stringify(pkg.experiments, null, 2) + '\n', 'utf8')
  writeFileSync(join(dir, 'limits.md'), pkg.limits, 'utf8')
}

/** Load an experiment/1 package from a directory without trusting its claims until verified. */
export function readExperimentDir(dir: string): ExperimentPackage {
  return {
    manifest: JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as ExperimentManifest,
    question: JSON.parse(readFileSync(join(dir, 'question.json'), 'utf8')) as ExperimentQuestion,
    methods: JSON.parse(readFileSync(join(dir, 'methods.json'), 'utf8')) as ExperimentMethods,
    experiments: JSON.parse(readFileSync(join(dir, 'experiments.json'), 'utf8')) as ExperimentWitnesses,
    limits: readFileSync(join(dir, 'limits.md'), 'utf8'),
  }
}

export type AdoptionOutcome = {
  adopted: boolean
  status: 'adopted' | 'refused' | 'rejected'
  reason: string
  missingOps?: string[]
  unsupportedCheckers?: string[]
  publicPassed: number
  publicTotal: number
  privateExecutionPassed: number
  privateExecutionTotal: number
  applicabilityPassed: number
  applicabilityTotal: number
  learnedCounterexamples: number
  skill?: Skill
}

/** Verify, stage and conditionally adopt an experiment/1 package into a clean scope. */
export function adoptExperiment(
  db: Store,
  scope: Scope,
  pkg: ExperimentPackage,
  options: {
    privateExecution?: Pair[]
    privateApplicability?: ApplicabilityCaseInput[]
    supportedOps?: Set<string>
    supportedCheckers?: Set<string>
    sourcePrefix?: string
  } = {},
): AdoptionOutcome {
  const { manifest, question, methods, experiments, limits } = pkg
  ensure(manifest.format === 'experiment/1' && manifest.interpreter === 'intent/1', 'invalid experiment format')
  const { digest, ...manifestBody } = manifest
  ensure(sha(canonical(manifestBody)) === digest, 'manifest digest mismatch')
  ensure(sha(canonical(question)) === manifest.digests.question, 'question digest mismatch')
  ensure(sha(canonical(methods)) === manifest.digests.methods, 'methods digest mismatch')
  ensure(sha(canonical(experiments)) === manifest.digests.experiments, 'experiments digest mismatch')
  ensure(sha(limits) === manifest.digests.limits, 'limits digest mismatch')
  ensure(sizeBytes(pkg) <= manifest.handling.maxBytes, 'experiment exceeds handling byte limit')

  const supportedOps = options.supportedOps ?? new Set(Object.keys(opSet))
  const supportedCheckers = options.supportedCheckers ?? new Set(['intent-eval/1', 'applicability-exam/1'])
  const missingOps = manifest.requiredOps.filter((op) => !supportedOps.has(op))
  if (missingOps.length) {
    return {
      adopted: false,
      status: 'refused',
      reason: 'unsupported_operation',
      missingOps,
      publicPassed: 0,
      publicTotal: 0,
      privateExecutionPassed: 0,
      privateExecutionTotal: 0,
      applicabilityPassed: 0,
      applicabilityTotal: 0,
      learnedCounterexamples: experiments.counterexamples.length,
    }
  }
  const unsupportedCheckers = manifest.checkers.filter((c) => !supportedCheckers.has(c))
  if (unsupportedCheckers.length) {
    return {
      adopted: false,
      status: 'refused',
      reason: 'unsupported_checker',
      unsupportedCheckers,
      publicPassed: 0,
      publicTotal: 0,
      privateExecutionPassed: 0,
      privateExecutionTotal: 0,
      applicabilityPassed: 0,
      applicabilityTotal: 0,
      learnedCounterexamples: experiments.counterexamples.length,
    }
  }

  // Validate program bounds and verify all ops present in AST are allowed.
  validate(methods.candidate.program)
  const candOps = [...collectOps(methods.candidate.program)]
  const missingCandOps = candOps.filter((op) => !supportedOps.has(op))
  if (missingCandOps.length) {
    return {
      adopted: false,
      status: 'refused',
      reason: 'unsupported_operation',
      missingOps: missingCandOps,
      publicPassed: 0,
      publicTotal: 0,
      privateExecutionPassed: 0,
      privateExecutionTotal: 0,
      applicabilityPassed: 0,
      applicabilityTotal: 0,
      learnedCounterexamples: experiments.counterexamples.length,
    }
  }
  ensure(fingerprint(methods.candidate.program) === methods.candidate.hash, 'candidate hash mismatch')

  const publicCases: Pair[] = [
    ...question.positiveCases,
    ...experiments.counterexamples.map(({ input, expected }) => ({ input, expected })),
  ]
  const evalCase = (p: Program, pair: Pair) => {
    try {
      return equal(execute(p, pair.input, manifest.handling.maxFuel), pair.expected)
    } catch {
      return false
    }
  }
  const publicPassed = publicCases.filter((c) => evalCase(methods.candidate.program, c)).length
  if (publicPassed !== publicCases.length) {
    return {
      adopted: false,
      status: 'rejected',
      reason: 'failed_public_cases',
      publicPassed,
      publicTotal: publicCases.length,
      privateExecutionPassed: 0,
      privateExecutionTotal: 0,
      applicabilityPassed: 0,
      applicabilityTotal: 0,
      learnedCounterexamples: experiments.counterexamples.length,
    }
  }

  const school = new School(db, scope)
  const source = (options.sourcePrefix ?? 'experiment:') + manifest.id.slice(0, 12)
  const privateExec = options.privateExecution ?? []
  const privateApp = options.privateApplicability ?? []

  // Run private execution exam locally if provided, otherwise verify public + counterexamples cleanly.
  const privateExecutionPassed = privateExec.filter((c) => evalCase(methods.candidate.program, c)).length
  if (privateExec.length && privateExecutionPassed !== privateExec.length) {
    return {
      adopted: false,
      status: 'rejected',
      reason: 'failed_private_execution_exam',
      publicPassed,
      publicTotal: publicCases.length,
      privateExecutionPassed,
      privateExecutionTotal: privateExec.length,
      applicabilityPassed: 0,
      applicabilityTotal: 0,
      learnedCounterexamples: experiments.counterexamples.length,
    }
  }

  // Stage training + sealed cases in the clean scope to promote via School.evaluate.
  const seenInputs = new Set<string>()
  const uniqueTrain: Pair[] = []
  for (const c of question.positiveCases) {
    const k = canonical(c.input)
    if (!seenInputs.has(k)) {
      seenInputs.add(k)
      uniqueTrain.push(c)
    }
  }
  for (const c of experiments.counterexamples) {
    const k = canonical(c.input)
    if (!seenInputs.has(k)) {
      seenInputs.add(k)
      uniqueTrain.push({ input: c.input, expected: c.expected })
    }
  }
  ensure(uniqueTrain.length >= 3, 'at least three distinct public cases required for adoption')
  const trainSet = uniqueTrain
  const sealedSet = privateExec.filter(c => {
    const key = canonical(c.input)
    if (seenInputs.has(key)) return false
    seenInputs.add(key)
    return true
  })
  if (sealedSet.length < 2) return {
    adopted: false, status: 'refused', reason: 'need_fresh_local_exam',
    publicPassed, publicTotal: publicCases.length, privateExecutionPassed, privateExecutionTotal: privateExec.length,
    applicabilityPassed: 0, applicabilityTotal: privateApp.length, learnedCounterexamples: 0,
  }
  ensure(trainSet.length >= 3 && sealedSet.length >= 2, 'need three train and two sealed cases')

  // Private questions can refute a guard. They cannot teach one or enter a later publication.
  const allAppCases = [...question.applicability, ...privateApp.map(c => ({ ...c, split: 'sealed' as const }))]
  const guard = methods.candidate.guard ?? learnGuard(question.applicability)

  // Keep the candidate invisible to other connections until both exams have finished.
  return db.transaction((): AdoptionOutcome => {
    const beforeCount = school.cases(question.contract).length
    ensure(beforeCount === 0, 'receiver scope already has contract cases')

    school.teach(question.contract, 'train', trainSet, source)
    school.teach(question.contract, 'sealed', sealedSet, source)
    const prop = school.propose(question.contract, methods.candidate.program, source, undefined, guard)
    const evalResult = school.evaluate(question.contract, question.description, prop.id)
    if (evalResult.status !== 'promoted' || !evalResult.skill) {
      return {
        adopted: false,
        status: 'rejected',
        reason: 'evaluation_rejected:' + evalResult.reason,
        publicPassed,
        publicTotal: publicCases.length,
        privateExecutionPassed,
        privateExecutionTotal: privateExec.length,
        applicabilityPassed: 0,
        applicabilityTotal: allAppCases.length,
        learnedCounterexamples: experiments.counterexamples.length,
      }
    }

    let appPassed = 0
    if (allAppCases.length) {
      teachApplicability(db, scope, question.contract, allAppCases.map((c, idx) => ({
        ...c,
        id: c.id ?? sha(canonical([question.contract, idx, c.query, c.input])),
        source,
      })))
      const appReport = evaluateApplicability(db, scope, question.contract, guard!)
      appPassed = appReport.passed
      if (appReport.status !== 'passed') {
        // Quarantine the skill in the clean scope because it failed the local applicability exam.
        db.append(scope, 'quarantined', { contract: question.contract, reason: 'failed_applicability_exam' }, [
          { table: 'head', id: question.contract, value: { id: null, blocked: [evalResult.skill.hash] } },
        ])
        return {
          adopted: false,
          status: 'rejected',
          reason: 'failed_applicability_exam',
          publicPassed,
          publicTotal: publicCases.length,
          privateExecutionPassed,
          privateExecutionTotal: privateExec.length,
          applicabilityPassed: appPassed,
          applicabilityTotal: allAppCases.length,
          learnedCounterexamples: experiments.counterexamples.length,
        }
      }
    }

    return {
      adopted: true,
      status: 'adopted',
      reason: 'both_exams_passed',
      publicPassed,
      publicTotal: publicCases.length,
      privateExecutionPassed,
      privateExecutionTotal: privateExec.length,
      applicabilityPassed: appPassed,
      applicabilityTotal: allAppCases.length,
      learnedCounterexamples: experiments.counterexamples.length,
      skill: evalResult.skill,
    }
  })
}

function sizeBytes(pkg: ExperimentPackage): number {
  return Buffer.byteLength(canonical(pkg.question) + canonical(pkg.methods) + canonical(pkg.experiments) + pkg.limits)
}
