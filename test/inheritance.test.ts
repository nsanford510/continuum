import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Engine, Store, adoptExperiment, publishExperiment, teachApplicability, evaluateSkillExams } from '../src/index.ts'
import { runSuccessionPackageDemo } from '../lab/experiment.ts'
import { pairedTrial } from '../lab/paired.ts'

test('identical controllers across reopens preserve supported answers and stop repeating reviewed errors', async () => {
  const { results, summary } = await pairedTrial()
  assert.equal(results.length, 30)
  assert(results.every(r => r.calls === 4 && r.correctMarker))
  const [base, corrected, structured] = summary
  assert.equal(base.initialErrors, 10)
  assert.equal(base.repeatedErrors, 10)
  assert.equal(base.paraphraseErrors, 10)
  assert.equal(corrected.initialErrors, 10)
  assert.equal(corrected.repeatedErrors, 0)
  assert.equal(corrected.paraphraseErrors, 0)
  assert.equal(structured.initialErrors, 0)
  assert.equal(structured.repeatedErrors, 0)
  assert.equal(structured.paraphraseErrors, 0)
})

test('a private counterexample cannot train the guard or leave a partially promoted skill', t => {
  const db = new Store()
  t.after(() => db.close())
  const e = new Engine(db, { world: 'trial', roles: { reader: { mission: 'Check' } }, models: {} })
  const school = e.school('reader')
  const contract = 'upper'
  const pairs = (a: string[]) => a.map(input => ({ input, expected: input.toUpperCase() }))
  school.teach(contract, 'train', pairs(['a','b','c']), 'train')
  school.teach(contract, 'sealed', pairs(['d','e']), 'fixture')
  teachApplicability(db, school.who, contract, [
    { query: 'Capitalise text', input: 'f', expect: 'apply', source: 'manual' },
    { query: 'Capitalise first letter', input: 'gh', expect: 'decline', source: 'referee', split: 'sealed' },
  ])
  const outcome = evaluateSkillExams(school, contract, 'Capitalise text')
  assert.equal(outcome.selection.status, 'failed')
  assert.equal(outcome.overall, 'failed')
  assert.equal(school.current(contract), undefined)
  assert.equal(db.list(school.who, 'skill').length, 0)
  assert(school.cases(contract).filter(c => c.split === 'sealed').every(c => c.used))
  assert(!outcome.guard.forbiddenAny?.includes('first'))
})

test('adoption cannot recycle public labels as a fresh exam or republish private choice tests', t => {
  const { pkg, successorDb } = runSuccessionPackageDemo()
  t.after(() => successorDb.close())
  const dest = new Store()
  t.after(() => dest.close())
  const scope = { world: 'local', agent: 'fresh' }
  const publicPairs = pkg.question.positiveCases
  assert.equal(adoptExperiment(dest, scope, pkg, { privateExecution: publicPairs }).reason, 'need_fresh_local_exam')
  assert.deepEqual(dest.entries(scope), [])
  const result = adoptExperiment(dest, scope, pkg, {
    privateExecution: [{ input: 'a| lime ', expected: 'LIME' }, { input: 'b| amber ', expected: 'AMBER' }],
    privateApplicability: [{ query: 'Uppercase the trimmed last field', input: 'internal-example|birch',
      expect: 'apply', source: 'private' }],
  })
  assert.equal(result.adopted, true)
  const next = publishExperiment(dest, scope, pkg.question.contract, { source: 'republished' })
  assert.doesNotMatch(JSON.stringify(next), /internal-example|a\| lime /)
})

test('a controller cannot force a qualified method after a near miss', async t => {
  const { engine, successorDb, successorScope } = runSuccessionPackageDemo()
  t.after(() => successorDb.close())
  const active = engine.school(successorScope.agent).current('ticket')!
  engine.host.models.default = { id: 'insistent', async decide() {
    return { op: 'perform', contract: 'ticket', version: active.id }
  } }
  const job = await engine.drive(engine.start(successorScope.agent, 'Return the first field', 'a| b ', { calls: 1 }).id)
  assert.equal(engine.learning(job.id).events[0].outcome, 'rejected')
})
