import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Engine,
  Practice,
  Store,
  claimReview,
  commitReview,
  recoverReviewLeases,
  runReviewCheck,
  stepReview,
} from '../src/index.ts'
import type { Fixtures, Host } from '../src/index.ts'

const world = 'lab', agent = 'reader', contract = 'ticket'
const exercise = { contract, description: 'Uppercase last field', source: 'fixture' }
const expected = (s: string) => s.split('|').at(-1)!.trim().toUpperCase()

async function setupPending(clock: () => number, policy?: Host['learning']) {
  const db = new Store(':memory:', clock)
  const host: Host = {
    world,
    learning: policy,
    roles: { [agent]: { mission: 'Apply ticket' } },
    models: {
      default: {
        id: 'worker',
        async decide(c) {
          return { op: 'perform', contract, version: c.skills[0].version }
        },
      },
    },
  }
  const engine = new Engine(db, host)
  const practice = new Practice(engine.school(agent))
  for (const x of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed'])
    practice.review(exercise, x, expected(x))
  const job = await engine.drive(engine.start(agent, exercise.description, 'east| moss ').id)
  return { db, engine, job, scope: engine.scope(agent) }
}

test('review worker recovers after stopping at claim, during check, and before saving while blocking stale workers', async () => {
  let now = 1000
  const { db, job, scope } = await setupPending(() => now)
  try {
    let calls = 0
    const fixtures: Fixtures = {
      [agent]: {
        [contract]: {
          source: 'oracle',
          version: '1',
          check(input, receiptId) {
            calls++
            return { id: 'oracle.' + receiptId, expected: expected(String(input)) }
          },
        },
      },
    }

    // 1. Stop after claim: another worker sees empty before lease expiry, then recovers once after expiry.
    const claim1 = claimReview(db, scope, fixtures, undefined, { leaseMs: 500 })!
    assert(claim1)
    assert.equal(claim1.attempts, 1)
    assert.equal(stepReview(db, scope, fixtures).status, 'empty')
    now = claim1.leaseUntil
    const out2 = stepReview(db, scope, fixtures)
    assert.equal(out2.status, 'completed')
    assert.equal(out2.verdict?.verdict, 'conflict')
    assert.equal(calls, 1)

    // Stale first worker wakes up and tries to publish -> rejected without touching committed state.
    const staleLabel = runReviewCheck({ ...claim1, leaseUntil: now + 1000 }, fixtures[agent][contract], () => now)
    assert.equal(commitReview(db, scope, claim1, fixtures[agent][contract], staleLabel).status, 'stale')
    assert.equal(db.rows('SELECT * FROM review_result').length, 1)
    assert.equal(db.rows('SELECT * FROM feedback_event').length, 1)
  } finally {
    db.close()
  }

  // 2. Stop during check (lease expires before commitReview) and stop before saving (SQLite fault).
  now = 1000
  const second = await setupPending(() => now)
  try {
    const fixtures: Fixtures = {
      [agent]: {
        [contract]: {
          source: 'oracle',
          version: '1',
          check(input, receiptId) {
            return { id: 'oracle.' + receiptId, expected: expected(String(input)) }
          },
        },
      },
    }
    const claim = claimReview(second.db, second.scope, fixtures, undefined, { leaseMs: 500 })!
    const label = runReviewCheck(claim, fixtures[agent][contract], () => now)
    now = claim.leaseUntil
    assert.equal(commitReview(second.db, second.scope, claim, fixtures[agent][contract], label).reason, 'lease expired')
    assert.equal(second.db.rows('SELECT * FROM review_result').length, 0)

    // Inject SQLite fault before saving review_result; transaction rolls back and next worker recovers.
    second.db.db.exec(`
      CREATE TEMP TRIGGER fault_review BEFORE INSERT ON review_result
      BEGIN SELECT RAISE(ABORT, 'review commit fault'); END;
    `)
    assert.throws(() => stepReview(second.db, second.scope, fixtures, undefined, { leaseMs: 500 }), /review commit fault/)
    assert.equal(second.db.rows('SELECT * FROM feedback_event').length, 0)
    assert.equal(second.engine.learning(second.job.id).reviews.find(r => r.checker === 'grade-receipt/1')!.state, 'leased')
    second.db.db.exec('DROP TRIGGER fault_review')
    now += 500
    const recovered = stepReview(second.db, second.scope, fixtures, undefined, { leaseMs: 500 })
    assert.equal(recovered.status, 'completed')
    assert.equal(second.engine.learning(second.job.id).feedback.length, 1)
  } finally {
    second.db.close()
  }
  assert(job.id)
})

test('transient checker failures retry up to three times with zero paid budget before entering unresolved', async () => {
  let now = 1000
  const first = await setupPending(() => now)
  try {
    let attempts = 0
    const fixtures: Fixtures = {
      [agent]: {
        [contract]: {
          source: 'oracle',
          version: '1',
          check(input, receiptId) {
            attempts++
            if (attempts < 3) throw Error('transient checker error ' + attempts)
            return { id: 'oracle.' + receiptId, expected: expected(String(input)) }
          },
        },
      },
    }
    const r1 = stepReview(first.db, first.scope, fixtures, undefined, { retryDelayMs: 250 })
    assert.equal(r1.status, 'retry')
    // Not due yet.
    assert.equal(stepReview(first.db, first.scope, fixtures, undefined, { retryDelayMs: 250 }).status, 'empty')
    now += 250
    const r2 = stepReview(first.db, first.scope, fixtures, undefined, { retryDelayMs: 250 })
    assert.equal(r2.status, 'retry')
    now += 250
    const r3 = stepReview(first.db, first.scope, fixtures, undefined, { retryDelayMs: 250 })
    assert.equal(r3.status, 'completed')
    const rev = first.engine.learning(first.job.id).reviews.find(r => r.checker === 'grade-receipt/1')!
    assert.deepEqual([rev.state, rev.attempts, rev.budget], ['completed', 3, 0])
  } finally {
    first.db.close()
  }

  now = 1000
  const second = await setupPending(() => now)
  try {
    let calls = 0
    const failing: Fixtures = {
      [agent]: {
        [contract]: {
          source: 'oracle',
          version: '1',
          check() {
            calls++
            throw Error('persistent outage')
          },
        },
      },
    }
    assert.equal(stepReview(second.db, second.scope, failing).status, 'retry')
    assert.equal(stepReview(second.db, second.scope, failing).status, 'retry')
    assert.equal(stepReview(second.db, second.scope, failing).status, 'unresolved')
    assert.equal(stepReview(second.db, second.scope, failing).status, 'empty')
    assert.equal(calls, 3)
    const rev = second.engine.learning(second.job.id).reviews.find(r => r.checker === 'grade-receipt/1')!
    assert.deepEqual([rev.state, rev.attempts, rev.budget, rev.lastFailure], ['unresolved', 3, 0, 'persistent outage'])
  } finally {
    second.db.close()
  }

  // Three lost leases also exhaust attempts into unresolved.
  now = 1000
  const third = await setupPending(() => now)
  try {
    const fixtures: Fixtures = {
      [agent]: {
        [contract]: {
          source: 'oracle', version: '1',
          check(input, receiptId) { return { id: 'oracle.' + receiptId, expected: expected(String(input)) } },
        },
      },
    }
    for (let i = 0; i < 3; i++) {
      const claim = claimReview(third.db, third.scope, fixtures, undefined, { leaseMs: 100 })!
      assert.equal(claim.attempts, i + 1)
      now = claim.leaseUntil
    }
    assert.equal(recoverReviewLeases(third.db, third.scope), 1)
    assert.equal(stepReview(third.db, third.scope, fixtures).status, 'empty')
    const rev = third.engine.learning(third.job.id).reviews.find(r => r.checker === 'grade-receipt/1')!
    assert.deepEqual([rev.state, rev.attempts, rev.lastFailure], ['unresolved', 3, 'lease_expired'])
  } finally {
    third.db.close()
  }
})

test('commitReview rejects policy changes and expired candidates without publishing', async () => {
  let now = 1000
  const { db, engine, job, scope } = await setupPending(() => now, { version: 'policy/1', retain: () => true })
  try {
    const fixtures: Fixtures = {
      [agent]: {
        [contract]: {
          source: 'oracle', version: '1',
          check(input, receiptId) { return { id: 'oracle.' + receiptId, expected: expected(String(input)) } },
        },
      },
    }
    const policy1 = { version: 'policy/1', retain: () => true }
    const claim = claimReview(db, scope, fixtures, policy1, { leaseMs: 8 * 86400000 })!
    const label = runReviewCheck(claim, fixtures[agent][contract], () => now)

    const policyChanged = commitReview(db, scope, claim, fixtures[agent][contract], label, {
      version: 'policy/2', retain: () => true,
    })
    assert.equal(policyChanged.status, 'stale')
    assert.equal(policyChanged.reason, 'policy changed')

    now = claim.expires
    const expired = commitReview(db, scope, claim, fixtures[agent][contract], label, policy1)
    assert.equal(expired.status, 'stale')
    assert.equal(expired.reason, 'review expired')
    assert.equal(engine.learning(job.id).feedback.length, 0)
  } finally {
    db.close()
  }
})
