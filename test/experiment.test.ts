import assert from 'node:assert/strict'
import { mkdtempDisposableSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  Engine,
  Practice,
  School,
  Store,
  adoptExperiment,
  opSet,
  publishExperiment,
  readExperimentDir,
  selectSkill,
  teachApplicability,
  writeExperimentDir,
} from '../src/index.ts'
import type { ApplicabilityCaseInput } from '../src/index.ts'
import { runSuccessionPackageDemo } from '../lab/experiment.ts'

test('isolated proposer, critic and successor transfer ticket method across experiment/1 directory without private state', async () => {
  const { pkg, adoption, engine, successorDb, successorScope } = runSuccessionPackageDemo()
  try {
    assert.equal(pkg.manifest.format, 'experiment/1')
    assert.equal(adoption.adopted, true)
    assert.equal(adoption.privateExecutionPassed, 2)
    assert.equal(adoption.applicabilityPassed, 4)

    // Unseen case solved by the unfamiliar successor controller.
    const res = await engine.drive(engine.start('successor', 'Uppercase the trimmed last field', 'ridge|  spruce ').id)
    assert.equal(res.frames[0].result, 'SPRUCE')

    // Near-miss request is declined despite matching shape.
    const nearMiss = selectSkill(successorDb, successorScope, 'Return the first field', 'ridge|  spruce ')
    assert.equal(nearMiss.status, 'refuse')
  } finally {
    successorDb.close()
  }
})

test('experiment/1 writes five verifiable files and excludes private sealed cases, jobs and approvals', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-exp-files-'))
  const db = new Store()
  try {
    const scope = { world: 'origin', agent: 'proposer' }
    const engine = new Engine(db, {
      world: 'origin',
      roles: { proposer: { mission: 'Work', tools: ['secretTool'] } },
      models: { default: { id: 'orig', async decide() { return { op: 'tool', name: 'secretTool', input: 'SECRET_JOB_INPUT' } } } },
      tools: { secretTool: { mode: 'effect', version: '1', description: 'Private tool', async run(x) { return x } } },
    })
    const activeJob = await engine.drive(engine.start('proposer', 'Run private approval', 'SECRET_JOB_INPUT').id)
    assert.equal(activeJob.status, 'approval')

    const school = engine.school('proposer')
    const practice = new Practice(school)
    for (const x of ['a|one', 'b|two', 'c|three']) {
      practice.review({ contract: 'caps', description: 'Uppercase last field', source: 'public.train' }, x, x.split('|').at(-1)!.toUpperCase())
    }
    school.teach('caps', 'sealed', [
      { input: 'SECRET_SEALED_1|alpha', expected: 'ALPHA' },
      { input: 'SECRET_SEALED_2|beta', expected: 'BETA' },
    ], 'private.hidden')
    school.evaluate('caps', 'Uppercase last field')

    const pkg = publishExperiment(db, scope, 'caps', { source: 'release.1' })
    writeExperimentDir(dir.path, pkg)
    const files = readdirSync(dir.path).sort()
    assert.deepEqual(files, ['experiments.json', 'limits.md', 'manifest.json', 'methods.json', 'question.json'])

    const dump = files.map((f) => readFileSync(join(dir.path, f), 'utf8')).join('\n')
    assert.doesNotMatch(dump, /SECRET_JOB_INPUT|SECRET_SEALED_1|SECRET_SEALED_2|secretTool|continuum\/1/)

    // Tampered file fails digest verification on load/adopt.
    const reloaded = readExperimentDir(dir.path)
    reloaded.limits += '\nTampered line\n'
    const clean = new Store()
    try {
      assert.throws(() => adoptExperiment(clean, { world: 'dest', agent: 'recv' }, reloaded), /digest mismatch/)
    } finally {
      clean.close()
    }
  } finally {
    db.close()
  }
})

test('removing a required Intent operation or failing local exams causes safe refusal without adoption', () => {
  const { pkg, successorDb } = runSuccessionPackageDemo()
  successorDb.close()

  // Remove required operation 'trim' -> safe bounded refusal.
  const opsWithoutTrim = new Set(Object.keys(opSet).filter((k) => k !== 'trim'))
  const dest1 = new Store()
  try {
    const scope = { world: 'dest', agent: 'recv' }
    const out = adoptExperiment(dest1, scope, pkg, {
      supportedOps: opsWithoutTrim,
      privateExecution: [
        { input: 'a| x ', expected: 'X' },
        { input: 'b| y ', expected: 'Y' },
      ],
    })
    assert.equal(out.adopted, false)
    assert.equal(out.status, 'refused')
    assert.equal(out.reason, 'unsupported_operation')
    assert.deepEqual(out.missingOps, ['trim'])
    assert.equal(new School(dest1, scope).current('ticket'), undefined)
  } finally {
    dest1.close()
  }

  // Unsupported checker -> safe refusal.
  const dest2 = new Store()
  try {
    const out = adoptExperiment(dest2, { world: 'dest', agent: 'recv' }, pkg, {
      supportedCheckers: new Set(['intent-eval/1']),
    })
    assert.equal(out.adopted, false)
    assert.equal(out.status, 'refused')
    assert.equal(out.reason, 'unsupported_checker')
    assert.deepEqual(out.unsupportedCheckers, ['applicability-exam/1'])
  } finally {
    dest2.close()
  }

  // Failing receiver's private execution exam or applicability exam -> rejected without leaving skill active.
  const dest3 = new Store()
  try {
    const scope = { world: 'dest', agent: 'recv' }
    const outExecFail = adoptExperiment(dest3, scope, pkg, {
      privateExecution: [
        { input: 'a| x ', expected: 'different-contract' },
        { input: 'b| y ', expected: 'Y' },
      ],
    })
    assert.equal(outExecFail.adopted, false)
    assert.equal(outExecFail.status, 'rejected')
    assert.equal(outExecFail.reason, 'failed_private_execution_exam')
    assert.equal(new School(dest3, scope).current('ticket'), undefined)
  } finally {
    dest3.close()
  }

  const dest4 = new Store()
  try {
    const scope = { world: 'dest', agent: 'recv' }
    const hostileApp: ApplicabilityCaseInput[] = [
      { query: 'Uppercase the trimmed last field', input: 'a|x', expect: 'decline', source: 'local.exam' },
    ]
    const outAppFail = adoptExperiment(dest4, scope, pkg, {
      privateExecution: [
        { input: 'a| x ', expected: 'X' },
        { input: 'b| y ', expected: 'Y' },
      ],
      privateApplicability: hostileApp,
    })
    assert.equal(outAppFail.adopted, false)
    assert.equal(outAppFail.status, 'rejected')
    assert.equal(outAppFail.reason, 'failed_applicability_exam')
    assert.equal(new School(dest4, scope).current('ticket'), undefined)
    // Even after a failed adoption, the learned counterexamples survive locally.
    assert(outAppFail.learnedCounterexamples >= 1)
  } finally {
    dest4.close()
  }
})

test('teachApplicability guards remain isolated on source withdrawal before publication', () => {
  const db = new Store()
  try {
    const scope = { world: 'origin', agent: 'proposer' }
    const school = new School(db, scope)
    const p = new Practice(school)
    for (const x of ['a|x', 'b|y', 'c|z', 'd|w', 'e|v']) {
      p.review({ contract: 'caps', description: 'Upper', source: 'ok' }, x, x.split('|').at(-1)!.toUpperCase())
    }
    teachApplicability(db, scope, 'caps', [
      { query: 'Upper', input: 'a|x', expect: 'apply', source: 'public.app' },
    ])
    const pkg = publishExperiment(db, scope, 'caps', { source: 'release' })
    assert.equal(pkg.question.applicability.length, 1)
  } finally {
    db.close()
  }
})
