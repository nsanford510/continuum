import { applyFeedback, policyName, resumeRepairs } from './feedback.ts'
import { isWithdrawn } from './lineage.ts'
import { ensure, scopeKey, str, uid } from './store.ts'
import type { Store, Scope, Value } from './store.ts'
import type { Receipt } from './learn.ts'
import type { LearningPolicy } from './learning.ts'

// Synchronous local oracles only. A checker sees the input, never the proposed output.
// It must be pure because an interrupted lease can cause another invocation.
export type Fixture = {
  source: string
  version: string
  check(input: Value, receipt: string): { id: string; expected: Value } | null
}
export type Fixtures = Record<string, Fixture>

const leaseMs = 30_000
const maxAttempts = 3
type Ticket = {
  candidate: string; token: string; receipt: Receipt; expires: number
  policy: string; source: string; version: string; attempt: number
}

function claim(db: Store, scope: Scope, fixtures: Fixtures, policy?: LearningPolicy): Ticket | undefined {
  const { world, agent } = scope
  const contracts = Object.keys(fixtures)
  if (!contracts.length) return
  ensure(contracts.length <= 64, 'too many fixtures')
  return db.transaction(() => {
    const now = db.clock()
    const job = db.rows(`SELECT j.*,e.policy,c.expires,p.value
      FROM review_job j JOIN learning_event e ON e.world=j.world AND e.agent=j.agent AND e.key=j.event
      JOIN candidate c ON c.world=j.world AND c.agent=j.agent AND c.id=j.candidate
      JOIN live_projection p ON p.owner=? AND p.section='attempt' AND p.key=json_extract(e.refs,'$[0]')
      WHERE j.world=? AND j.agent=? AND j.checker='grade-receipt/1'
        AND ((j.state='pending' AND j.nextDue<=?) OR (j.state='leased' AND j.leaseUntil<=?))
        AND json_extract(p.value,'$.contract') IN (SELECT value FROM json_each(?))
      ORDER BY j.rowid LIMIT 1`, scopeKey(scope), world, agent, now, now, JSON.stringify(contracts))[0]
    if (!job) return
    const receipt: Receipt = JSON.parse(job.value)
    const oracle = fixtures[receipt.contract]
    const source = str(oracle.source, 200), version = str(oracle.version, 100)
    const invalid = receipt.skill !== job.target || job.policy !== policyName(policy) ||
      isWithdrawn(db, scope, source) || (job.attempts > 0 &&
        (job.fixtureSource !== source || job.fixtureVersion !== version))
    const state = job.expires <= now ? 'expired' : invalid ? 'cancelled' :
      job.attempts >= maxAttempts ? 'unresolved' : 'leased'
    const token = state === 'leased' ? uid() : ''
    db.run(`UPDATE review_job SET state=?,lease=?,leaseUntil=?,attempts=attempts+?,
      fixtureSource=?,fixtureVersion=?,lastFailure=? WHERE world=? AND agent=? AND candidate=?`,
      state, token, token ? now + leaseMs : 0, token ? 1 : 0, source, version,
      token ? '' : state, world, agent, job.candidate)
    if (!token) return
    return { token, receipt, source, version, candidate: job.candidate as string,
      policy: job.policy as string, expires: Number(job.expires), attempt: Number(job.attempts) + 1 }
  })
}

function checkOne(db: Store, scope: Scope, job: Ticket, fixtures: Fixtures, policy?: LearningPolicy) {
  const { world, agent } = scope
  const { receipt, source, version, candidate, token } = job
  let answer: ReturnType<Fixture['check']> = null
  let failure = 'no_label'
  try {
    answer = fixtures[receipt.contract].check(structuredClone(receipt.input), receipt.id)
  } catch {
    failure = 'checker_failed'
  }
  db.transaction(() => {
    const now = db.clock()
    const leased = db.rows(`SELECT leaseUntil FROM review_job
      WHERE world=? AND agent=? AND candidate=? AND state='leased' AND lease=? AND target=?`,
      world, agent, candidate, token, receipt.skill)[0]
    if (!leased || leased.leaseUntil <= now) return
    const finish = (state: string, reason: string) => db.run(`UPDATE review_job
      SET state=?,lastFailure=?,lease='',leaseUntil=0,nextDue=?
      WHERE world=? AND agent=? AND candidate=? AND lease=?`,
      state, reason, state === 'pending' ? now + 1000 * job.attempt : 0, world, agent, candidate, token)
    const live = db.get<Receipt>(scope, 'attempt', receipt.id)
    const fixture = fixtures[receipt.contract]
    if (job.expires <= now) return finish('expired', 'expired')
    if (!live || live.skill !== receipt.skill || !db.get(scope, 'skill', receipt.skill) ||
      isWithdrawn(db, scope, source) || fixture?.version !== version || fixture.source !== source ||
      policyName(policy) !== job.policy) return finish('cancelled', 'authority_changed')
    if (!answer) return finish(job.attempt < maxAttempts ? 'pending' : 'unresolved', failure)
    // A rejected label must not leave a half-applied grade or stop unrelated jobs.
    db.db.exec('SAVEPOINT review_label')
    try {
      const result = applyFeedback(db, scope, { kind: 'grade', id: answer.id, source,
        receipt: receipt.id, version: receipt.skill, contract: receipt.contract, expected: answer.expected }, policy)
      ensure(result.receipt === receipt.id, 'mismatched fixture label')
      db.db.exec('RELEASE review_label')
    } catch (error) {
      db.db.exec('ROLLBACK TO review_label; RELEASE review_label')
      if ((error as NodeJS.ErrnoException)?.code?.startsWith('ERR_SQLITE')) throw error
      finish('unresolved', 'invalid_label')
    }
  })
}

/** Bounded, host-driven ticks. No timer, paid inference, or I/O inside a write transaction. */
export function reviewDue(db: Store, scope: Scope, fixtures: Fixtures = {}, policy?: LearningPolicy) {
  ensure(!db.db.isTransaction, 'review requires a committed transition')
  for (let i = 0; i < 8; i++) {
    const ticket = claim(db, scope, fixtures, policy)
    if (!ticket) break
    checkOne(db, scope, ticket, fixtures, policy)
  }
  resumeRepairs(db, scope, policy)
}
