import { canonical, compact, ensure, str, uid } from './store.ts'
import type { Scope, Store, Value } from './store.ts'
import type { Receipt } from './learn.ts'
import type { LearningPolicy } from './learning.ts'
import { applyFeedback, policyName, resumeRepairs } from './feedback.ts'
import type { Feedback, FeedbackResult } from './feedback.ts'
import { isWithdrawn } from './lineage.ts'

export type Fixture = {
  source: string
  version: string
  check: (input: Value, receiptId: string) => { id: string; expected: Value }
}
export type Fixtures = Record<string, Record<string, Fixture>>

export type ReviewClaim = {
  world: string
  agent: string
  candidate: string
  event: string
  policy: string
  checker: 'grade-receipt/1'
  contract: string
  version: string
  receiptId: string
  input: Value
  lease: string
  leaseUntil: number
  attempts: number
  expires: number
  fixtureSource: string
  fixtureVersion: string
}

export type ReviewOutcome = {
  status: 'completed' | 'retry' | 'unresolved' | 'stale' | 'cancelled' | 'empty'
  verdict?: FeedbackResult
  reason?: string
  claim?: ReviewClaim
}

export type ReviewOptions = {
  leaseMs?: number
  retryDelayMs?: number
  maxAttempts?: number
}

const isSqliteError = (err: unknown) =>
  err instanceof Error && 'code' in err && String(err.code).startsWith('ERR_SQLITE')

/** Release expired review leases or transition exhausted obligations to unresolved. */
export function recoverReviewLeases(db: Store, scope: Scope, maxAttempts = 3): number {
  ensure(Number.isSafeInteger(maxAttempts) && maxAttempts > 0, 'invalid maxAttempts')
  return db.transaction(() => {
    const now = db.clock()
    const expired = db.rows(
      `SELECT candidate, attempts, lease FROM review_job
       WHERE world=? AND agent=? AND state='leased' AND leaseUntil<=?`,
      scope.world, scope.agent, now,
    )
    let count = 0
    for (const row of expired) {
      const res = row.attempts >= maxAttempts
        ? db.run(
            `UPDATE review_job
             SET state='unresolved', lease='', leaseUntil=0, nextDue=0, lastFailure='lease_expired'
             WHERE world=? AND agent=? AND candidate=? AND state='leased' AND lease=?`,
            scope.world, scope.agent, row.candidate, row.lease,
          )
        : db.run(
            `UPDATE review_job
             SET state='pending', lease='', leaseUntil=0, nextDue=?, lastFailure='lease_expired'
             WHERE world=? AND agent=? AND candidate=? AND state='leased' AND lease=?`,
            now, scope.world, scope.agent, row.candidate, row.lease,
          )
      count += Number(res.changes)
    }
    return count
  })
}

/** Claim at most one due receipt-grading review obligation with an atomic lease. */
export function claimReview(
  db: Store,
  scope: Scope,
  fixtures: Fixtures | undefined,
  policy?: LearningPolicy,
  options: ReviewOptions = {},
): ReviewClaim | undefined {
  const agentFixtures = fixtures?.[scope.agent]
  if (!agentFixtures) return undefined
  const maxAttempts = options.maxAttempts ?? 3
  const leaseMs = options.leaseMs ?? 30_000
  ensure(Number.isSafeInteger(maxAttempts) && maxAttempts > 0, 'invalid maxAttempts')
  ensure(Number.isSafeInteger(leaseMs) && leaseMs > 0, 'invalid review lease')

  return db.transaction(() => {
    recoverReviewLeases(db, scope, maxAttempts)
    const now = db.clock()
    const activePolicy = policyName(policy)
    // Remove obsolete obligations even when they never become claimable again.
    db.run(`UPDATE review_job AS j SET state='expired',lease='',leaseUntil=0,nextDue=0,lastFailure='expired'
      WHERE world=? AND agent=? AND state IN ('pending','leased') AND EXISTS (
        SELECT 1 FROM candidate c WHERE c.world=j.world AND c.agent=j.agent
          AND c.id=j.candidate AND c.expires<=?)`, scope.world, scope.agent, now)
    db.run(`UPDATE review_job AS j SET state='cancelled',lease='',leaseUntil=0,nextDue=0,lastFailure='policy_changed'
      WHERE world=? AND agent=? AND state='pending' AND EXISTS (
        SELECT 1 FROM learning_event e WHERE e.world=j.world AND e.agent=j.agent
          AND e.key=j.event AND e.policy<>?)`, scope.world, scope.agent, activePolicy)
    const candidates = db.rows(
      `SELECT j.event, j.candidate, j.checker, j.target, j.attempts, e.policy, e.refs, c.expires
       FROM review_job j
       JOIN learning_event e ON e.world=j.world AND e.agent=j.agent AND e.key=j.event
       JOIN candidate c ON c.world=j.world AND c.agent=j.agent AND c.id=j.candidate
       WHERE j.world=? AND j.agent=? AND j.checker='grade-receipt/1'
         AND j.state='pending' AND j.nextDue<=? AND c.expires>? AND j.attempts<? AND j.budget=0
         AND e.policy=?
       ORDER BY j.nextDue ASC, e.rowid ASC, j.rowid ASC`,
      scope.world, scope.agent, now, now, maxAttempts, activePolicy,
    )
    for (const row of candidates) {
      const refs = JSON.parse(row.refs) as string[]
      const receiptId = refs[0]
      if (!receiptId) continue
      const receipt = db.get<Receipt>(scope, 'attempt', receiptId)
      if (!receipt || receipt.skill !== row.target || !db.get(scope, 'skill', receipt.skill)) continue
      const fixture = agentFixtures[receipt.contract]
      if (!fixture || isWithdrawn(db, scope, fixture.source)) continue
      if (
        db.rows(
          'SELECT 1 FROM review_result WHERE world=? AND agent=? AND candidate=?',
          scope.world, scope.agent, row.candidate,
        ).length
      ) {
        continue
      }
      const lease = uid()
      const leaseUntil = now + leaseMs
      const updated = db.run(
        `UPDATE review_job
         SET state='leased', lease=?, leaseUntil=?, attempts=attempts+1, fixtureSource=?, fixtureVersion=?
         WHERE world=? AND agent=? AND candidate=? AND state='pending'`,
        lease, leaseUntil, fixture.source, fixture.version, scope.world, scope.agent, row.candidate,
      )
      ensure(updated.changes === 1, 'review claim conflict')
      return {
        world: scope.world,
        agent: scope.agent,
        candidate: row.candidate,
        event: row.event,
        policy: row.policy,
        checker: 'grade-receipt/1' as const,
        contract: receipt.contract,
        version: receipt.skill,
        receiptId: receipt.id,
        input: JSON.parse(canonical(receipt.input)) as Value,
        lease,
        leaseUntil,
        attempts: row.attempts + 1,
        expires: row.expires,
        fixtureSource: fixture.source,
        fixtureVersion: fixture.version,
      }
    }
    return undefined
  })
}

/** Execute a bounded pure fixture check strictly outside any SQLite transaction. */
export function runReviewCheck(
  claim: ReviewClaim,
  fixture: Fixture,
  clock: () => number,
): { id: string; expected: Value } {
  ensure(clock() < claim.leaseUntil, 'review lease expired before check')
  ensure(
    fixture.source === claim.fixtureSource && fixture.version === claim.fixtureVersion,
    'fixture changed before check',
  )
  const out = fixture.check(structuredClone(claim.input), claim.receiptId)
  ensure(out && typeof out === 'object', 'invalid fixture result')
  const id = str(out.id, 200)
  ensure(out.expected !== undefined, 'missing expected value')
  compact(out.expected, 8192)
  return { id, expected: JSON.parse(canonical(out.expected)) as Value }
}

/** Record a transient check failure and either reschedule or mark unresolved. */
export function failReview(
  db: Store,
  scope: Scope,
  claim: ReviewClaim,
  failure: string,
  options: ReviewOptions = {},
): ReviewOutcome {
  const maxAttempts = options.maxAttempts ?? 3
  const retryDelayMs = options.retryDelayMs ?? 0
  ensure(Number.isSafeInteger(maxAttempts) && maxAttempts > 0, 'invalid maxAttempts')
  ensure(Number.isSafeInteger(retryDelayMs) && retryDelayMs >= 0, 'invalid retryDelayMs')
  return db.transaction(() => {
    const row = db.rows(
      `SELECT state, lease, attempts FROM review_job WHERE world=? AND agent=? AND candidate=?`,
      scope.world, scope.agent, claim.candidate,
    )[0]
    if (!row || row.state !== 'leased' || row.lease !== claim.lease) {
      return { status: 'stale' as const, reason: 'lost lease', claim }
    }
    const reason = (failure || 'check_failed').slice(0, 200)
    if (row.attempts >= maxAttempts) {
      ensure(
        db.run(
          `UPDATE review_job
           SET state='unresolved', lease='', leaseUntil=0, nextDue=0, lastFailure=?
           WHERE world=? AND agent=? AND candidate=? AND lease=?`,
          reason, scope.world, scope.agent, claim.candidate, claim.lease,
        ).changes === 1,
        'review unresolved update failed',
      )
      return { status: 'unresolved' as const, reason, claim }
    }
    const nextDue = db.clock() + retryDelayMs
    ensure(
      db.run(
        `UPDATE review_job
         SET state='pending', lease='', leaseUntil=0, nextDue=?, lastFailure=?
         WHERE world=? AND agent=? AND candidate=? AND lease=?`,
        nextDue, reason, scope.world, scope.agent, claim.candidate, claim.lease,
      ).changes === 1,
      'review retry update failed',
    )
    return { status: 'retry' as const, reason, claim }
  })
}

/** Atomically revalidate lease, policy, expiry, fixture identity, source and version before publishing. */
export function commitReview(
  db: Store,
  scope: Scope,
  claim: ReviewClaim,
  fixture: Fixture,
  label: { id: string; expected: Value },
  policy?: LearningPolicy,
): ReviewOutcome {
  return db.transaction(() => {
    const now = db.clock()
    const row = db.rows(
      `SELECT j.state, j.lease, j.leaseUntil, j.fixtureSource, j.fixtureVersion, j.attempts,
              e.policy, c.expires
       FROM review_job j
       JOIN learning_event e ON e.world=j.world AND e.agent=j.agent AND e.key=j.event
       JOIN candidate c ON c.world=j.world AND c.agent=j.agent AND c.id=j.candidate
       WHERE j.world=? AND j.agent=? AND j.candidate=?`,
      scope.world, scope.agent, claim.candidate,
    )[0]
    if (!row || row.state !== 'leased' || row.lease !== claim.lease) {
      return { status: 'stale' as const, reason: 'lost lease', claim }
    }
    if (row.leaseUntil <= now) {
      return { status: 'stale' as const, reason: 'lease expired', claim }
    }
    if (row.expires <= now) {
      return { status: 'stale' as const, reason: 'review expired', claim }
    }
    if (row.policy !== policyName(policy)) {
      return { status: 'stale' as const, reason: 'policy changed', claim }
    }
    if (
      fixture.source !== claim.fixtureSource ||
      fixture.version !== claim.fixtureVersion ||
      row.fixtureSource !== fixture.source ||
      row.fixtureVersion !== fixture.version
    ) {
      return { status: 'stale' as const, reason: 'fixture changed', claim }
    }
    if (isWithdrawn(db, scope, fixture.source)) {
      return { status: 'stale' as const, reason: 'withdrawn source', claim }
    }
    const receipt = db.get<Receipt>(scope, 'attempt', claim.receiptId)
    if (!receipt || receipt.contract !== claim.contract || receipt.skill !== claim.version || !db.get(scope, 'skill', claim.version)) {
      return { status: 'stale' as const, reason: 'unavailable receipt or skill', claim }
    }
    if (
      db.rows(
        'SELECT 1 FROM review_result WHERE world=? AND agent=? AND candidate=?',
        scope.world, scope.agent, claim.candidate,
      ).length
    ) {
      return { status: 'stale' as const, reason: 'already completed', claim }
    }

    const feedback: Feedback = {
      kind: 'grade',
      id: label.id,
      source: fixture.source,
      contract: claim.contract,
      version: claim.version,
      receipt: claim.receiptId,
      expected: label.expected,
    }
    try {
      const verdict = applyFeedback(db, scope, feedback, policy)
      return { status: 'completed' as const, verdict, claim }
    } catch (err) {
      if (isSqliteError(err)) throw err
      const msg = err instanceof Error ? err.message.slice(0, 200) : 'feedback rejected'
      if (msg === 'feedback retention denied') {
        db.run(
          `UPDATE review_job
           SET state='cancelled', lease='', leaseUntil=0, nextDue=0, lastFailure=?
           WHERE world=? AND agent=? AND candidate=? AND lease=?`,
          msg, scope.world, scope.agent, claim.candidate, claim.lease,
        )
        return { status: 'cancelled' as const, reason: msg, claim }
      }
      throw err
    }
  })
}

/** Claim one due review, check outside SQLite, then revalidate and commit or reschedule. */
export function stepReview(
  db: Store,
  scope: Scope,
  fixtures: Fixtures | undefined,
  policy?: LearningPolicy,
  options: ReviewOptions = {},
): ReviewOutcome {
  ensure(!db.db.isTransaction, 'review step must run outside SQLite transaction')
  const claim = claimReview(db, scope, fixtures, policy, options)
  if (!claim) return { status: 'empty' }
  const fixture = fixtures![scope.agent][claim.contract]
  let label: { id: string; expected: Value }
  try {
    label = runReviewCheck(claim, fixture, db.clock)
  } catch (err) {
    return failReview(db, scope, claim, err instanceof Error ? err.message : 'check failed', options)
  }
  try {
    return commitReview(db, scope, claim, fixture, label, policy)
  } catch (err) {
    if (isSqliteError(err)) throw err
    return failReview(db, scope, claim, err instanceof Error ? err.message : 'commit failed', options)
  }
}

/** Drain bounded due review work and pending repairs outside SQLite transactions. */
export function drainReviews(
  db: Store,
  scope: Scope,
  fixtures: Fixtures | undefined,
  policy?: LearningPolicy,
  options: ReviewOptions = {},
): ReviewOutcome[] {
  ensure(!db.db.isTransaction, 'review drain must run outside SQLite transaction')
  const outcomes: ReviewOutcome[] = []
  if (fixtures?.[scope.agent]) {
    const delay = options.retryDelayMs ?? 0
    for (let i = 0; i < 64; i++) {
      const out = stepReview(db, scope, fixtures, policy, options)
      if (out.status === 'empty') break
      outcomes.push(out)
      if (out.status === 'stale' || (out.status === 'retry' && delay > 0)) break
    }
  }
  resumeRepairs(db, scope, policy)
  return outcomes
}
