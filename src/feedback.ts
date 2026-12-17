import { canonical, compact, ensure, equal, ident, sha, str } from './store.ts'
import type { Scope, Store, Value } from './store.ts'
import type { Grade, Receipt } from './learn.ts'
import { School } from './learn.ts'
import { Practice } from './practice.ts'
import type { LearningPolicy } from './learning.ts'
import { isWithdrawn } from './lineage.ts'

type SourceEvent = { id: string; source: string }
export type Feedback = SourceEvent & (
  | { kind: 'grade'; contract: string; version: string; receipt: string; expected: Value }
  | { kind: 'example'; contract: string; description: string; input: Value; expected: Value }
  | { kind: 'selection'; event: string; version: string; appropriate: boolean }
)
export type FeedbackResult = SourceEvent & {
  kind: Feedback['kind']
  key: string
  event: string
  verdict: 'confirmed' | 'conflict' | 'accepted' | 'repeat'
  version?: string
  receipt?: string
  contract?: string
  stale?: boolean
  settled?: string | null
  observedAt: number
}

export function policyName(policy?: LearningPolicy) {
  return policy?.version ?? 'synthetic-local/1'
}

export function permitsFeedback(scope: Scope, policy: LearningPolicy | undefined, event: Feedback, input: Value) {
  if (!policy) return true
  try {
    return policy.retain(structuredClone({
      ...scope, phase: 'feedback', goal: event.kind, run: event.id, frame: event.id, input, observation: event,
    })) === true
  } catch {
    return false
  }
}

// The execution receipt fixes the input and skill. Only the host supplies the independent label.
function receiptFor(school: School, label: Extract<Feedback, { kind: 'grade' }>) {
  const r = school.db.get<Receipt>(school.who, 'attempt', str(label.receipt, 100))
  ensure(r && r.contract === ident(label.contract) && r.skill === str(label.version, 100), 'wrong receipt or version')
  ensure(school.db.get(school.who, 'skill', r.skill), 'unavailable receipt version')
  return r
}

function observation(db: Store, scope: Scope, event: Feedback) {
  if (event.kind === 'example') return
  const byReceipt = event.kind === 'grade'
  const row = db.rows(
    `SELECT e.key,e.policy,e.refs,c.id,c.expires,j.state,j.checker,j.target
     FROM learning_event e JOIN review_job j ON e.world=j.world AND e.agent=j.agent AND e.key=j.event
     JOIN candidate c ON c.world=j.world AND c.agent=j.agent AND c.id=j.candidate
     WHERE e.world=? AND e.agent=? AND j.checker=? AND j.target=? AND
     ${byReceipt ? "json_extract(e.refs,'$[0]')=?" : 'e.key=?'}`,
    scope.world, scope.agent, byReceipt ? 'grade-receipt/1' : 'check-selection/1',
    str(event.version, 100), byReceipt ? event.receipt : str(event.event, 2048),
  )[0]
  if (event.kind === 'selection') ensure(row, 'unknown selection event or version')
  return row
}

function grade(school: School, receipt: Receipt, expected: Value, source: string, result: FeedbackResult) {
  const { db, who } = school
  const prior = db.get<Grade>(who, 'grade', receipt.id)
  if (prior) {
    const sample = school.cases(receipt.contract).find(c => equal(c.input, receipt.input))
    ensure(sample && equal(expected, sample.expected), 'conflicting receipt label')
  }
  const verdict = prior ?? school.grade(receipt.id, expected, source)
  result.receipt = receipt.id
  result.version = receipt.skill
  result.verdict = prior ? 'repeat' : verdict.correct ? 'confirmed' : 'conflict'
  result.stale = verdict.stale
  result.settled = verdict.settled
}

/** Called only by the host adapter or a revalidated worker inside a write transaction. */
export function applyFeedback(db: Store, scope: Scope, raw: Feedback, policy?: LearningPolicy): FeedbackResult {
  ensure(db.db.isTransaction, 'feedback requires transaction')
  const body = compact(raw, 24000)
  const label: Feedback = JSON.parse(body)
  ensure(label && ['grade', 'example', 'selection'].includes(label.kind), 'invalid feedback kind')
  const { world, agent } = scope
  const source = str(label.source, 200), id = str(label.id, 200)
  ensure(!isWithdrawn(db, scope, source), 'withdrawn feedback source')
  const prior = db.rows('SELECT digest,result FROM feedback_event WHERE world=? AND agent=? AND source=? AND externalId=?',
    world, agent, source, id)[0]
  const digest = sha(body)
  if (prior) {
    ensure(prior.digest === digest, 'conflicting feedback ID reuse')
    return JSON.parse(prior.result)
  }
  const school = new School(db, scope)
  const receipt = label.kind === 'grade' ? receiptFor(school, label) : undefined
  const input = label.kind === 'example' ? label.input : receipt?.input ?? null
  ensure(permitsFeedback(scope, policy, label, input), 'feedback retention denied')
  const job = observation(db, scope, label)
  if (job) {
    ensure(job.policy === policyName(policy), 'feedback policy changed')
    ensure(job.expires > db.clock() && job.state !== 'cancelled', 'review expired or cancelled')
  }
  const result: FeedbackResult = {
    source, id, key: canonical([world, agent, source, id, 'feedback']), kind: label.kind,
    observedAt: db.clock(), event: job?.key ?? '', verdict: 'accepted',
  }
  if (label.kind === 'selection') {
    ensure(typeof label.appropriate === 'boolean' && job?.state !== 'completed', 'invalid or settled selection')
    ensure(db.get(scope, 'memory', label.version) || db.get(scope, 'skill', label.version), 'unavailable selection')
    result.verdict = label.appropriate ? 'confirmed' : 'conflict'
    result.version = label.version
  } else {
    const contract = ident(label.contract)
    result.contract = contract
    compact(label.expected, 8192)
    if (label.kind === 'grade') {
      grade(school, receipt!, label.expected, source, result)
    } else {
      const description = str(label.description, 500)
      compact(input, 8192)
      const cases = school.cases(contract)
      const existing = cases.find(c => equal(c.input, input))
      const active = school.current(contract)
      if (existing) {
        ensure(equal(existing.expected, label.expected), 'contradictory label, version the contract')
        result.verdict = 'repeat'
      } else if (active) {
        // A new labelled monitoring case is never used as a fresh sealed exam.
        grade(school, school.apply(contract, input, active.id), label.expected, source, result)
      } else {
        const split = cases.filter(c => c.split === 'train').length < 3 ? 'train' : 'sealed'
        school.teach(contract, split, [{ input, expected: label.expected }], source)
        if (split === 'sealed' && cases.some(c => c.split === 'sealed' && !c.used)) {
          db.run(`INSERT INTO repair_queue VALUES(?,?,?,?,?,?,?)
                  ON CONFLICT(world,agent,contract) DO UPDATE SET
                  description=excluded.description,source=excluded.source,policy=excluded.policy,triggerKey=excluded.triggerKey`,
            world, agent, contract, description, source, policyName(policy), result.key)
        }
      }
    }
  }
  ensure(db.run('INSERT INTO feedback_event VALUES(?,?,?,?,?,?,?,?,?)',
    world, agent, result.key, source, id, digest, result.event, result.observedAt, canonical(result),
  ).changes === 1, 'feedback write failed')
  if (job && job.state !== 'completed') {
    ensure(db.run('INSERT INTO review_result VALUES(?,?,?,?,?,?)',
      world, agent, job.id, result.key, job.checker, job.target,
    ).changes === 1, 'review result write failed')
    ensure(db.run(`UPDATE review_job SET state='completed',lease='',leaseUntil=0,nextDue=0,lastFailure=''
                   WHERE world=? AND agent=? AND candidate=?`,
      world, agent, job.id,
    ).changes === 1, 'review completion failed')
  }
  if (result.event && (result.verdict === 'confirmed' || result.verdict === 'conflict')) {
    db.run(
      "UPDATE use_decision SET verdict=? WHERE world=? AND agent=? AND event=? AND verdict<>'conflict'",
      result.verdict, world, agent, result.event,
    )
  }
  return result
}

/** A crash can leave the work queued. Rehearsal rechecks active versions and unused exams on restart. */
export function resumeRepairs(db: Store, scope: Scope, policy?: LearningPolicy) {
  ensure(!db.db.isTransaction, 'synthesis requires a committed training set')
  const { world, agent } = scope
  const rows = db.rows('SELECT * FROM repair_queue WHERE world=? AND agent=? ORDER BY rowid LIMIT 8', world, agent)
  for (const work of rows) {
    if (work.policy === policyName(policy) && !isWithdrawn(db, scope, work.source)) {
      const { contract, description, source } = work
      // An old untrusted proposal must not consume the repair's fresh exams.
      new Practice(new School(db, scope)).rehearse({ contract, description, source }, false)
    }
    db.run('DELETE FROM repair_queue WHERE world=? AND agent=? AND contract=? AND triggerKey=?',
      world, agent, work.contract, work.triggerKey)
  }
}
