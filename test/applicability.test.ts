import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Engine,
  Practice,
  School,
  Store,
  disagreesOn,
  evaluateApplicability,
  evaluateSkillExams,
  findDisagreement,
  learnGuard,
  selectSkill,
  teachApplicability,
  withdraw,
} from '../src/index.ts'
import type { ApplicabilityCaseInput, Program } from '../src/index.ts'

const scope = { world: 'lab', agent: 'analyst' }

const sumCases: ApplicabilityCaseInput[] = [
  { query: 'Add all the numbers', input: [2, 2, 5], expect: 'apply', source: 'exam' },
  { query: 'Sum every number in the list', input: [1, 1, 4], expect: 'apply', source: 'exam' },
  { query: 'Add the distinct numbers', input: [2, 2, 5], expect: 'decline', source: 'exam' },
  { query: 'Sum unique values', input: [1, 1, 4], expect: 'decline', source: 'exam' },
  { query: 'Add the numbers', input: [2, 2, 5], expect: 'clarify', source: 'exam' },
]

const distinctCases: ApplicabilityCaseInput[] = [
  { query: 'Add the distinct numbers', input: [2, 2, 5], expect: 'apply', source: 'exam' },
  { query: 'Sum unique values in the list', input: [1, 1, 4], expect: 'apply', source: 'exam' },
  { query: 'Add all the numbers', input: [2, 2, 5], expect: 'decline', source: 'exam' },
  { query: 'Sum every number', input: [1, 1, 4], expect: 'decline', source: 'exam' },
  { query: 'Add the numbers', input: [2, 2, 5], expect: 'clarify', source: 'exam' },
]

function trainAdditionSkills(db: Store) {
  const school = new School(db, scope)
  const practice = new Practice(school)
  for (const arr of [[1, 2], [2, 3, 4], [5, 5], [1, 1, 2], [3, 3, 3]]) {
    practice.review(
      { contract: 'add_all', description: 'Add all numbers including duplicates', source: 'oracle' },
      arr,
      arr.reduce((a, b) => a + b, 0),
    )
  }
  for (const arr of [[1, 2], [2, 3, 4], [5, 5], [1, 1, 2], [3, 3, 3]]) {
    practice.review(
      { contract: 'add_distinct', description: 'Add distinct unique numbers', source: 'oracle' },
      arr,
      [...new Set(arr)].reduce((a, b) => a + b, 0),
    )
  }
  teachApplicability(db, scope, 'add_all', sumCases)
  teachApplicability(db, scope, 'add_distinct', distinctCases)
  return school
}

test('two independent exams separate execution from applicability and handle [2,2,5], underspecified requests and missing skills', () => {
  const db = new Store()
  try {
    const school = trainAdditionSkills(db)
    const addGuard = learnGuard(sumCases)
    const distinctGuard = learnGuard(distinctCases)

    // Execution and applicability are tested independently:
    // A naive guard passes execution ([2,2,5] => 9) yet fails the selection exam.
    const naiveGuard = { keywordsAny: ['add', 'sum'], shape: '[number]' }
    const badSelection = evaluateApplicability(db, scope, 'add_all', naiveGuard, {
      overrideGuard: { add_distinct: distinctGuard },
    })
    assert.equal(badSelection.status, 'failed')
    assert.equal(school.apply('add_all', [2, 2, 5]).output, 9)

    // Conversely, passing applicability fails execution if the candidate program is wrong.
    school.teach('broken_distinct', 'train', [
      { input: [1, 2], expected: 3 },
      { input: [2, 3], expected: 5 },
      { input: [4, 5], expected: 9 },
    ], 'oracle')
    school.teach('broken_distinct', 'sealed', [
      { input: [2, 2, 5], expected: 7 },
      { input: [1, 1, 4], expected: 5 },
    ], 'oracle')
    const pBad = school.propose('broken_distinct', [['sum']], 'model', undefined, distinctGuard)
    teachApplicability(db, scope, 'broken_distinct', distinctCases)
    const execFail = evaluateSkillExams(school, 'broken_distinct', 'Add distinct numbers', {
      guard: distinctGuard,
      proposalId: pBad.id,
      allowed: ['broken_distinct'],
    })
    assert.equal(execFail.execution.status, 'rejected')
    assert.equal(execFail.overall, 'failed')

    // Install learned guards on add_all and add_distinct and verify full two-exam pass.
    const allReport = evaluateSkillExams(school, 'add_all', 'Add all numbers', {
      guard: addGuard,
      overrideGuard: { add_distinct: distinctGuard },
    })
    const distinctReport = evaluateSkillExams(school, 'add_distinct', 'Add distinct numbers', {
      guard: distinctGuard,
      overrideGuard: { add_all: addGuard },
    })
    assert.equal(allReport.selection.status, 'passed')
    assert.equal(distinctReport.selection.status, 'passed')

    // Update live skill guards and test runtime selection on [2, 2, 5].
    const sAll = school.current('add_all')!
    const sDistinct = school.current('add_distinct')!
    db.append(scope, 'qualified', { contract: 'add_all' }, [
      { table: 'skill', id: sAll.id, value: { ...sAll, guard: addGuard } },
    ])
    db.append(scope, 'qualified', { contract: 'add_distinct' }, [
      { table: 'skill', id: sDistinct.id, value: { ...sDistinct, guard: distinctGuard } },
    ])

    const sumOut = selectSkill(db, scope, 'Add all the numbers', [2, 2, 5], { operationId: 'op-all' })
    assert.equal(sumOut.status, 'executed')
    assert.equal(sumOut.output, 9)
    assert.equal(sumOut.offered.length, 2)

    const distOut = selectSkill(db, scope, 'Add the distinct numbers', [2, 2, 5], { operationId: 'op-dist' })
    assert.equal(distOut.status, 'executed')
    assert.equal(distOut.output, 7)

    // Underspecified request on [2, 2, 5] disagrees (9 vs 7) -> elicits clarification.
    const ambiguous = selectSkill(db, scope, 'Add the numbers', [2, 2, 5], { operationId: 'op-clarify' })
    assert.equal(ambiguous.status, 'clarify')
    assert.equal(ambiguous.alternatives.length, 2)

    // On [2, 5] rivals agree (7 === 7) -> executes without needless clarification.
    const agreed = selectSkill(db, scope, 'Add the numbers', [2, 5], { operationId: 'op-agree' })
    assert.equal(agreed.status, 'executed')
    assert.equal(agreed.output, 7)

    // Missing skill -> bounded refusal.
    const missing = selectSkill(db, scope, 'Compute the median', [2, 2, 5], { operationId: 'op-miss' })
    assert.equal(missing.status, 'refuse')
    assert.equal(missing.reason, 'missing_skill')

    // Re-pinning blocks withdrawn skills cleanly.
    withdraw(db, scope, 'oracle')
    const afterWithdraw = selectSkill(db, scope, 'Add all the numbers', [2, 2, 5], { operationId: 'op-gone' })
    assert.equal(afterWithdraw.status, 'refuse')
  } finally {
    db.close()
  }
})

test('disagreement search finds minimal distinguishing witnesses and asks only when it matters', () => {
  const preserve: Program = [['upper'], ['split', '|'], ['at', -1]]
  const trim: Program = [['upper'], ['split', '|'], ['at', -1], ['trim']]
  assert.equal(disagreesOn(preserve, trim, 'west|amber').disagrees, false)
  const spaceWitness = findDisagreement(preserve, trim, ['west|amber'])!
  assert(spaceWitness)
  assert.notDeepEqual(spaceWitness.outputA, spaceWitness.outputB)
  assert(String(spaceWitness.input).length <= 3)

  const sum: Program = [['sum']]
  const distinct: Program = [['unique'], ['sum']]
  assert.equal(disagreesOn(sum, distinct, [2, 5]).disagrees, false)
  assert.equal(disagreesOn(sum, distinct, [2, 2, 5]).disagrees, true)
  const numWitness = findDisagreement(sum, distinct, [[2, 5]])!
  assert(numWitness)
  assert.deepEqual(numWitness.input, [2, 2])
  assert.equal(numWitness.outputA, 4)
  assert.equal(numWitness.outputB, 2)
})

test('Engine logs offered versions, choice, re-pinning outcome and verdict separately', async () => {
  const db = new Store()
  try {
    let tampered = false
    const engine = new Engine(db, {
      world: 'lab',
      roles: { analyst: { mission: 'Cite exact facts' } },
      models: {
        default: {
          id: 'select/script',
          async decide(ctx) {
            const m = ctx.memories.hits[0]
            if (!m) return { op: 'abstain', reason: 'No record available.' }
            if (tampered) {
              // Supersede the fact after selection was offered to verify pin_failed logging.
              engine.mind('analyst').observe(
                { key: 'Quartz', kind: 'fact', text: 'Quartz marker MINT', value: 'MINT', source: 'correction' },
                true,
              )
            }
            return { op: 'cite', memory: m.id }
          },
        },
      },
    })
    const fact = engine.mind('analyst').observe({
      key: 'Quartz', kind: 'fact', text: 'Quartz marker BASIL', value: 'BASIL', source: 'registry',
    })

    const okRun = await engine.drive(engine.start('analyst', 'What is the Quartz marker?').id)
    assert.equal(okRun.frames[0].result, 'BASIL')
    const okDecisions = engine.learning(okRun.id).decisions
    assert.equal(okDecisions.length, 1)
    assert.equal(okDecisions[0].channel, 'selector')
    assert.equal(okDecisions[0].selected, fact.id)
    assert.equal(okDecisions[0].pinned, fact.id)
    assert.equal(okDecisions[0].outcome, 'cited')
    assert.equal(okDecisions[0].offered.length, 1)

    // Trigger stale re-pin failure on the next run.
    tampered = true
    const staleRun = await engine.drive(engine.start('analyst', 'What is the Quartz marker?').id)
    const staleDecisions = engine.learning(staleRun.id).decisions
    assert.equal(staleDecisions[0].outcome, 'pin_failed')
    assert.equal(staleDecisions[0].pinned, 'none')
    assert.equal(staleDecisions[0].verdict, 'conflict')
  } finally {
    db.close()
  }
})
