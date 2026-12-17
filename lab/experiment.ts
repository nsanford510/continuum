/** Milestone 4 demonstration: isolated proposer, critic and clean successor over experiment/1. */
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  Engine,
  Practice,
  School,
  Store,
  adoptExperiment,
  canonical,
  findDisagreement,
  learnGuard,
  publishExperiment,
  readExperimentDir,
  selectSkill,
  teachApplicability,
  writeExperimentDir,
} from '../src/index.ts'
import type { ApplicabilityCaseInput, Program } from '../src/index.ts'

const appCases: ApplicabilityCaseInput[] = [
  { query: 'Uppercase the trimmed last field', input: 'west| pine ', expect: 'apply', source: 'contract.public' },
  { query: 'Format the final field in uppercase', input: 'east|oak', expect: 'apply', source: 'contract.public' },
  { query: 'Return the first field', input: 'west|pine', expect: 'decline', source: 'contract.public' },
  { query: 'Lowercase the last field', input: 'west|pine', expect: 'decline', source: 'contract.public' },
]

export function runSuccessionPackageDemo() {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-exp1-'))
  const pkgDir = join(dir.path, 'ticket-exp')
  const trainInputs = ['bay|fern', 'west|pine', 'pond|elm|leaf']
  const oracle = (s: string) => s.split('|').at(-1)!.trim().toUpperCase()

  // 1. Proposer (isolated store): learns from clean training data + sensitive internal note that must NOT leak.
  const proposerDb = new Store()
  const proposerScope = { world: 'proposer-lab', agent: 'proposer' }
  let pkg
  try {
    const proposerMind = new Engine(proposerDb, {
      world: proposerScope.world,
      roles: { proposer: { mission: 'Propose candidate methods' } },
      models: {},
    }).mind('proposer')
    proposerMind.note('PRIVATE_PROPOSER_SECRET_NOTE', 'proposer.internal')

    const school = new School(proposerDb, proposerScope)
    const practice = new Practice(school)
    for (const x of [...trainInputs, 'east|oak', 'pool|reed']) {
      practice.review(
        { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'public.train' },
        x,
        x.split('|').at(-1)!.toUpperCase(),
      )
    }
    const candidateV1 = school.current('ticket')!

    // 2. Critic (sees ONLY public contract + candidate program + rival, never hidden final labels).
    const rivalTrim: Program = [['split', '|'], ['at', -1], ['trim'], ['upper']]
    const witness = findDisagreement(candidateV1.program, rivalTrim, trainInputs)!
    assert(witness)

    // Host referee supplies the trusted label for the critic's witness -> repairs v1 -> v2.
    const witnessInput = 'east| moss '
    const receipt = school.apply('ticket', witnessInput)
    practice.review(
      { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'referee.witness' },
      witnessInput,
      oracle(witnessInput),
      receipt.id,
    )
    for (const fresh of ['dock| birch ', 'lake| sand ']) {
      practice.review(
        { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'referee.witness' },
        fresh,
        oracle(fresh),
      )
    }
    const repaired = school.current('ticket')!
    const guard = learnGuard(appCases)
    teachApplicability(proposerDb, proposerScope, 'ticket', appCases)
    proposerDb.append(proposerScope, 'qualified', { contract: 'ticket' }, [
      { table: 'skill', id: repaired.id, value: { ...repaired, guard } },
    ])

    pkg = publishExperiment(proposerDb, proposerScope, 'ticket', {
      source: 'proposer.release.1',
      rivals: [{ version: candidateV1.id, program: candidateV1.program }],
      distinctions: [
        {
          input: witness.input,
          rivalA: candidateV1.id,
          outputA: witness.outputA,
          rivalB: 'rival-trim',
          outputB: witness.outputB,
          transformation: witness.transformation,
        },
      ],
    })
    writeExperimentDir(pkgDir, pkg)
  } finally {
    proposerDb.close()
  }

  // 3. Clean Successor (fresh DB, no conversation, no original model, only the directory package).
  const loaded = readExperimentDir(pkgDir)
  const serialized = canonical(loaded)
  assert(!serialized.includes('PRIVATE_PROPOSER_SECRET_NOTE'))

  const successorDb = new Store()
  try {
    const successorScope = { world: 'successor-world', agent: 'successor' }
    const adoption = adoptExperiment(successorDb, successorScope, loaded, {
      privateExecution: [
        { input: 'north|  cedar ', expected: 'CEDAR' },
        { input: 'south|  maple  ', expected: 'MAPLE' },
      ],
    })
    assert.equal(adoption.adopted, true)
    const engine = new Engine(successorDb, {
      world: successorScope.world,
      roles: { successor: { mission: 'Solve unseen cases cleanly' } },
      models: {
        default: {
          id: 'unfamiliar-successor',
          async decide(c) {
            const out = selectSkill(successorDb, successorScope, c.goal, c.input)
            return out.status === 'executed'
              ? { op: 'answer', value: out.output }
              : { op: 'abstain', reason: out.status }
          },
        },
      },
    })
    return { pkg: loaded, adoption, engine, successorDb, successorScope }
  } catch (err) {
    successorDb.close()
    throw err
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { pkg, adoption, engine, successorDb, successorScope } = runSuccessionPackageDemo()
  try {
    const ok = await engine.drive(engine.start('successor', 'Uppercase the trimmed last field', 'ridge|  spruce ').id)
    const decline = selectSkill(successorDb, successorScope, 'Return the first field', 'ridge|  spruce ')
    console.log(
      canonical({
        format: pkg.manifest.format,
        requiredOps: pkg.manifest.requiredOps,
        adopted: adoption.adopted,
        unseenResult: ok.frames[0].result,
        nearMissStatus: decline.status,
      }),
    )
  } finally {
    successorDb.close()
  }
}
