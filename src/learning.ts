import { canonical, ensure, scopeKey, sha, uid } from './store.ts'
import type { Scope, Store, Value } from './store.ts'
import type { Action } from './model.ts'
import type { FeedbackResult } from './feedback.ts'

type Actor = { agent: string; frame: string }
type ToolRef = Actor & { id: string }
export type Submission = { kind: 'correction' | 'observation'; source: string }
export type LearningPolicy = {
  version: string
  retain: (event: Scope & {
    run: string; frame: string; goal: string; input: Value; phase: Phase | 'feedback'; observation: unknown
    submission?: Submission; tool?: { name: string; version: string }
  }) => boolean
}

// The journal records who actually participated. It never derives the set of
// participants from the decisions being audited.
export type Transition =
  | { kind: 'started' | 'reserved' | 'approved' | 'dispatched' | 'leaseExpired' |
      'expired' | 'exhausted' | 'cancelled'; detail: unknown }
  | { kind: 'checkpoint'; detail: (Actor & { model: string; action: unknown })[]; joins: Actor[] }
  | { kind: 'denied' | 'revoked' | 'uncertain'; detail: ToolRef & { digest?: string; expired?: boolean } }
  | { kind: 'returned' | 'reconciled'; detail: ToolRef & { result: Value } }

export type FrameResult =
  | { kind: 'recall' | 'abstain' | 'compute' | 'delegate' }
  | { kind: 'resolve'; evidence?: string[] }
  | { kind: 'tool'; effect: string }
  | { kind: 'answer'; value: Value }
  | { kind: 'note' | 'propose'; ref?: string; content: unknown }
  | { kind: 'cite'; memory: string }
  | { kind: 'perform' | 'apply'; receipt: string; skill: string; input: Value }
  | { kind: 'rejected'; code: string }
  | { kind: 'providerFailure' }

type EffectPhase = 'denied' | 'revoked' | 'uncertain' | 'result'
type Phase = 'frame' | 'direct' | 'join' | EffectPhase
type Slot = Actor & { phase: Phase; effect?: string }
export type Outcome = Actor & { retain: boolean } & (
  | { phase: 'frame' | 'direct'; result: FrameResult; goal: string; input: Value; submission?: Submission; decision?: UseDecisionInput }
  | { phase: 'join'; children: string[] }
  | { phase: Exclude<EffectPhase, 'result'>; effect: string }
  | { phase: 'result'; effect: string; name: string; version: string; input: Value; output: Value; failed: boolean }
)
type Run = { world: string; id: string; rev: number }
type Disposition = 'none' | 'withheld' | 'repeat' | 'candidate'
export type LearningEvent = Scope & Slot & {
  key: string; run: string; rev: number; outcome: Action['op'] | 'rejected' | 'providerFailure' | 'join' | EffectPhase
  disposition: Disposition; reason: string; refs: string[]; policy: string; observedAt: number
}
export type Review = {
  agent: string; event: string; candidate: string; kind: string; origin: string; policy: string
  checker: string; target: string; state: 'pending' | 'expired' | 'leased' | 'unresolved' | 'cancelled' | 'completed'
  leaseUntil: number; nextDue: number; lastFailure: string
  attempts: number; budget: number; expires: number; ageMs: number
}
export type UseDecisionInput = {
  channel: UseChannel
  interpretation: unknown
  offered: unknown[]
  selected: string
  pinned: string
  outcome: UseOutcome
  verdict: string
}
export type UseChannel = 'typed' | 'language' | 'selector' | 'controller'
export type UseOutcome =
  | 'executed'
  | 'cited'
  | 'abstained'
  | 'clarified'
  | 'refused'
  | 'pin_failed'
  | 'execution_failed'
  | 'withheld'
export type UseDecision = {
  world: string
  agent: string
  event: string
  run: string
  rev: number
  channel: UseChannel
  interpretation: unknown
  offered: unknown[]
  selected: string
  pinned: string
  outcome: UseOutcome
  verdict: string
  observedAt: number
}
export type LearningReport = {
  schema: 'learning-report/1'; world: string; run: string; revision: number; firstRevision: number | null
  events: LearningEvent[]; pending: Review[]; expired: Review[]; missing: string[]; unexpected: string[]
  reviews: Review[]; feedback: FeedbackResult[]; decisions: UseDecision[]
}

function expected(t: Transition): Slot[] {
  switch (t.kind) {
    case 'checkpoint':
      return [
        ...t.detail.map(({ agent, frame }) => ({ phase: 'frame' as const, agent, frame })),
        ...t.joins.map(({ agent, frame }) => ({ phase: 'join' as const, agent, frame })),
      ]
    case 'denied':
    case 'revoked':
    case 'uncertain':
    case 'returned':
    case 'reconciled': {
      const { frame, agent, id } = t.detail
      const phase = t.kind === 'returned' || t.kind === 'reconciled' ? 'result' : t.kind
      return [{ agent, frame, phase, effect: id }]
    }
    case 'started':
    case 'reserved':
    case 'approved':
    case 'dispatched':
    case 'leaseExpired':
    case 'expired':
    case 'exhausted':
    case 'cancelled':
      return []
    default:
      return unreachable(t)
  }
}
function unreachable(_: never): never {
  throw Error('unclassified transition')
}
function identity(run: Run, slot: Slot) {
  // A dispatch can finish normally OR by reconciliation. Both use one result key.
  const { agent, frame, effect, phase } = slot
  if (phase === 'direct') return canonical([run.world, agent, frame, phase])
  return canonical([run.world, agent, run.id, effect ?? run.rev, frame, phase])
}

type Item = {
  kind: string
  origin: 'model' | 'tool' | 'host' | 'runtime'
  content: unknown
  target?: string
  checker?: string
}
type Decision = { reason: string; refs: string[]; items: Item[] }

function provisional(kind: 'note' | 'propose', content: unknown, target?: string): Item {
  return {
    kind: kind === 'note' ? 'note' : 'proposal', origin: 'model', content, target,
    checker: kind === 'note' ? 'verify-claim/1' : 'test-program/1',
  }
}

function selectionItem(action: string, goal: string, input: Value, version: string): Item {
  return { kind: 'selection', origin: 'runtime', content: [action, goal, input, version],
    target: version, checker: 'check-selection/1' }
}

// A wrong choice is evidence against this use of this version. Retain the
// method for other requests. Never turn one counterexample into a global ban.
export function declined(db: Store, scope: Scope, policy: string, goal: string, input: Value,
  version: string, kind: 'fact' | 'skill') {
  const signatures = (kind === 'fact' ? ['cite'] : ['apply', 'perform'])
    .map(action => fingerprint(policy, selectionItem(action, goal, input, version)))
  return !!db.rows(`SELECT 1 FROM candidate c JOIN review_result r
      ON r.world=c.world AND r.agent=c.agent AND r.candidate=c.id
    JOIN feedback_event f ON f.world=r.world AND f.agent=r.agent AND f.key=r.feedback
    WHERE c.world=? AND c.agent=? AND c.fingerprint IN (?,?) AND c.expires>?
      AND r.checker='check-selection/1' AND r.target=? AND json_extract(f.result,'$.verdict')='conflict'
      AND NOT EXISTS (SELECT 1 FROM source_withdrawal WHERE owner=? AND source=f.source) LIMIT 1`,
    scope.world, scope.agent, signatures[0], signatures[1] ?? signatures[0], db.clock(), version, scopeKey(scope)).length
}

function classifyFrame(r: FrameResult, goal: string, input: Value): Decision {
  const selection = (version: string) => selectionItem(r.kind, goal, input, version)
  switch (r.kind) {
    case 'answer':
      return { reason: 'unverified_answer', refs: [], items: [
        { kind: 'answer', origin: 'model', content: [goal, input, r.value], checker: 'verify-claim/1' },
      ] }
    case 'note':
    case 'propose':
      ensure(r.ref, 'missing provisional reference')
      return { reason: r.kind === 'note' ? 'unverified_note' : 'unverified_proposal', refs: [r.ref], items: [
        provisional(r.kind, r.content, r.ref),
      ] }
    case 'apply':
    case 'perform':
      return { reason: 'ungraded_receipt', refs: [r.receipt, r.skill], items: [
        { kind: 'receipt', origin: 'runtime', content: [r.skill, r.input], target: r.skill, checker: 'grade-receipt/1' },
        selection(r.skill),
      ] }
    case 'cite':
      return { reason: 'check_selection', refs: [r.memory], items: [selection(r.memory)] }
    case 'providerFailure':
    case 'rejected':
      return { reason: r.kind === 'rejected' ? r.code : 'provider_unavailable', refs: [], items: [
        { kind: 'failure', origin: 'runtime', content: r },
      ] }
    case 'tool':
      return { reason: 'intent_only', refs: [r.effect], items: [] }
    case 'resolve':
      return { reason: 'no_observable_delta', refs: r.evidence ?? [], items: [] }
    case 'recall':
    case 'abstain':
    case 'compute':
    case 'delegate':
      return { reason: 'no_observable_delta', refs: [], items: [] }
    default:
      return unreachable(r)
  }
}

function classify(db: Store, run: Run, o: Outcome): Decision {
  switch (o.phase) {
    case 'direct':
    case 'frame': {
      const d = classifyFrame(o.result, o.goal, o.input)
      if (o.submission) {
        d.items.unshift({ kind: o.submission.kind, origin: 'host', content: [o.submission, o.input], checker: 'verify-input/1' })
        d.reason = 'unverified_' + o.submission.kind
      }
      return d
    }
    case 'join': {
      // Omit cross-agent, pre-migration and withheld witnesses. Reports are never votes.
      const refs = o.children.flatMap(child => db.rows(
        `SELECT key,disposition FROM learning_event WHERE world=? AND agent=? AND run=?
         AND frame=? AND phase='frame' ORDER BY rev DESC LIMIT 1`,
        run.world, o.agent, run.id, child,
      )).filter(row => row.disposition !== 'withheld').map(row => row.key)
      return { reason: 'reports_only', refs, items: [] }
    }
    case 'denied':
    case 'revoked':
    case 'uncertain':
      return { reason: o.phase === 'uncertain' ? 'await_reconciliation' : 'not_dispatched', refs: [], items: [] }
    case 'result':
      return { reason: o.failed ? 'pure_tool_failure' : 'unverified_tool_result', refs: [], items: [{
        kind: o.failed ? 'failure' : 'tool_result', origin: 'tool',
        content: [o.name, o.version, o.input, o.output], target: o.effect,
        checker: o.failed ? undefined : 'verify-tool/1',
      }] }
    default:
      return unreachable(o)
  }
}

const week = 7 * 86400000
function fingerprint(policy: string, item: Item) {
  return sha(canonical([policy, item.kind, item.origin, item.content]))
}

// Look up the original reference before staging a note/program. Repetition
// must not refresh note expiry or give a proposal another attempt at grading.
export function previousReference(
  db: Store, scope: Scope, policy: string, batch: Outcome[], kind: 'note' | 'propose', content: unknown,
): string | undefined {
  // Siblings have released their savepoints but learning rows are written only at save().
  for (const o of batch) {
    if (o.phase === 'frame' && o.agent === scope.agent && o.retain && o.result.kind === kind &&
        canonical(o.result.content) === canonical(content)) return o.result.ref
  }
  return db.rows(
    'SELECT target FROM candidate WHERE world=? AND agent=? AND fingerprint=? AND expires>?',
    scope.world, scope.agent, fingerprint(policy, provisional(kind, content)), db.clock(),
  )[0]?.target
}

// Only fingerprints and scoped references cross into these tables. No second
// text copy, truncated JSON value, model context, or independent support count.
function link(db: Store, event: LearningEvent, item: Item) {
  const { world, agent, key, observedAt, policy } = event
  const signature = fingerprint(policy, item)
  const prior = db.rows(
    'SELECT id FROM candidate WHERE world=? AND agent=? AND fingerprint=? AND expires>?',
    world, agent, signature, observedAt,
  )[0]
  if (prior) {
    db.run('UPDATE candidate SET occurrences=min(65535,occurrences+1) WHERE world=? AND agent=? AND id=?',
      world, agent, prior.id)
    event.refs.push(prior.id)
    return false
  }
  const id = uid(), target = item.target ?? key
  ensure(db.run(
    `INSERT INTO candidate(world,agent,id,fingerprint,kind,origin,firstEvent,target,expires)
     VALUES(?,?,?,?,?,?,?,?,?)`,
    world, agent, id, signature, item.kind, item.origin, key, target, observedAt + week,
  ).changes === 1, 'candidate write failed')
  event.refs.push(id)
  if (item.checker)
    ensure(db.run(
      'INSERT INTO review_job(world,agent,event,candidate,checker,target) VALUES(?,?,?,?,?,?)',
      world, agent, key, id, item.checker, target,
    ).changes === 1, 'review write failed')
  return true
}

function record(db: Store, run: Run, o: Outcome, policy: string, at: number) {
  const key = identity(run, o)
  const event: LearningEvent = {
    world: run.world, agent: o.agent, run: run.id, rev: run.rev, frame: o.frame, phase: o.phase,
    effect: 'effect' in o ? o.effect : undefined, key, policy, observedAt: at,
    outcome: 'result' in o ? o.result.kind : o.phase,
    disposition: 'withheld', reason: 'retention_denied', refs: [],
  }
  const digest = sha(canonical([policy, o.retain ? { ...o, decision: undefined } : { withheld: true, outcome: event.outcome }]))
  const existing = db.rows('SELECT digest FROM learning_event WHERE world=? AND agent=? AND key=?',
    run.world, o.agent, key)[0]
  if (existing) {
    ensure(existing.digest === digest, 'learning event content mismatch')
    return
  }
  if (o.retain) {
    const decision = classify(db, run, o)
    event.reason = decision.reason
    event.refs = decision.refs
    event.disposition = 'none'
    for (const item of decision.items) {
      if (link(db, event, item)) event.disposition = 'candidate'
      else if (event.disposition === 'none') event.disposition = 'repeat'
    }
    if (event.disposition === 'repeat') event.reason = 'same_source'
  }
  ensure(db.run(
    `INSERT INTO learning_event(world,agent,key,run,rev,frame,phase,effect,outcome,disposition,reason,
       refs,policy,observedAt,digest) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    run.world, event.agent, key, run.id, run.rev, o.frame, o.phase, event.effect ?? '',
    event.outcome, event.disposition, event.reason, canonical(event.refs), policy, at, digest,
  ).changes === 1, 'learning event write failed')
  if ('decision' in o && o.decision) {
    recordUseDecision(db, {
      world: run.world,
      agent: o.agent,
      event: key,
      run: run.id,
      rev: run.rev,
      observedAt: at,
      ...(o.retain
        ? o.decision
        : {
            channel: o.decision.channel,
            interpretation: { withheld: true },
            offered: [],
            selected: 'withheld',
            pinned: 'none',
            outcome: 'withheld' as const,
            verdict: 'none',
          }),
    })
  }
}

export function recordDirect(
  db: Store, scope: Scope, operationId: string, request: unknown, result: FrameResult, policy: string,
) {
  ensure(db.db.isTransaction, 'direct decision requires transaction')
  const run = { world: scope.world, id: canonical(['direct', scope.agent, operationId]), rev: 1 }
  const out: Outcome = {
    agent: scope.agent, phase: 'direct', frame: operationId, goal: result.kind,
    input: request as Value, retain: true, result,
  }
  record(db, run, out, policy, db.clock())
  return identity(run, out)
}

export function commitLearning(
  db: Store, run: Run, transition: Transition, observed: Outcome[], policy: string, at: number,
) {
  ensure(db.db.isTransaction, 'learning must commit with the transition')
  if (!db.run('INSERT INTO learning_run VALUES(?,?,?) ON CONFLICT(world,run) DO NOTHING',
    run.world, run.id, run.rev).changes)
    ensure(db.rows('SELECT 1 FROM learning_run WHERE world=? AND run=? AND firstRevision<=?',
      run.world, run.id, run.rev).length, 'missing learning revision')
  const keys = expected(transition).map(slot => identity(run, slot)).sort()
  const matches = (actual: string[]) => canonical(actual.sort()) === canonical(keys)
  ensure(new Set(keys).size === keys.length && matches(observed.map(o => identity(run, o))), 'incomplete learning coverage')
  // Frame order is the original reservation order, independent of provider completion order.
  for (const outcome of observed) record(db, run, outcome, policy, at)
  const rows = db.rows('SELECT agent,frame,phase,effect,key FROM learning_event WHERE world=? AND run=? AND rev=?',
    run.world, run.id, run.rev)
  ensure(matches(rows.map(row => row.key)) && rows.every(row => row.key === identity(run, {
    agent: row.agent, frame: row.frame, phase: row.phase, effect: row.effect || undefined,
  })), 'learning coverage mismatch after insert')
}

export function recordUseDecision(
  db: Store,
  decision: Omit<UseDecision, 'observedAt'> & { observedAt?: number },
) {
  return db.transaction(() => {
    const observedAt = decision.observedAt ?? db.clock()
    ensure(
      db.run(
        `INSERT INTO use_decision(world,agent,event,run,rev,channel,interpretation,offered,selected,pinned,outcome,verdict,observedAt)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(world,agent,event) DO UPDATE SET
           pinned=excluded.pinned, outcome=excluded.outcome, verdict=excluded.verdict`,
        decision.world,
        decision.agent,
        decision.event,
        decision.run,
        decision.rev,
        decision.channel,
        canonical(decision.interpretation),
        canonical(decision.offered),
        decision.selected,
        decision.pinned,
        decision.outcome,
        decision.verdict,
        observedAt,
      ).changes === 1,
      'use decision write failed',
    )
  })
}

export function inspectUseDecisions(db: Store, scope: Scope | Run): UseDecision[] {
  const run = 'id' in scope
  const rows = db.rows(
    run
      ? `SELECT world,agent,event,run,rev,channel,interpretation,offered,selected,pinned,outcome,verdict,observedAt
         FROM use_decision WHERE world=? AND run=? AND rev<=? ORDER BY rev,rowid`
      : `SELECT world,agent,event,run,rev,channel,interpretation,offered,selected,pinned,outcome,verdict,observedAt
         FROM use_decision WHERE world=? AND agent=? ORDER BY observedAt,rowid`,
    ...(run ? [scope.world, scope.id, scope.rev] : [scope.world, scope.agent]),
  )
  return rows.map((row) => ({
    ...row,
    interpretation: JSON.parse(row.interpretation),
    offered: JSON.parse(row.offered),
  })) as UseDecision[]
}

export function inspectLearning(db: Store, run: Run): LearningReport {
  const { world, id } = run
  const firstRevision: number | null = db.rows(
    'SELECT firstRevision FROM learning_run WHERE world=? AND run=?', world, id,
  )[0]?.firstRevision ?? null
  const wanted = new Set<string>()
  if (firstRevision !== null) {
    for (const row of db.rows('SELECT seq,body FROM journal WHERE run=? AND seq>=? AND seq<=?', id, firstRevision, run.rev)) {
      const t: Transition = JSON.parse(row.body)
      for (const slot of expected(t)) wanted.add(identity({ world, id, rev: row.seq }, slot))
    }
  }
  const events = db.rows(
    `SELECT world,agent,key,run,rev,frame,phase,effect,outcome,disposition,reason,refs,policy,observedAt
     FROM learning_event WHERE world=? AND run=? AND rev<=? ORDER BY rev,rowid`, world, id, run.rev,
  ).map(row => ({ ...row, effect: row.effect || undefined, refs: JSON.parse(row.refs) }) as LearningEvent)
  const unexpected: string[] = []
  for (const e of events) {
    if (identity({ world, id, rev: e.rev }, e) !== e.key || !wanted.delete(e.key)) unexpected.push(e.key)
  }
  const { reviews, feedback } = reviewReport(db, { world, id, rev: run.rev })
  const decisions = inspectUseDecisions(db, { world, id, rev: run.rev })
  return {
    schema: 'learning-report/1', world, run: id, revision: run.rev, firstRevision, events, reviews, feedback,
    decisions,
    pending: reviews.filter(job => job.state === 'pending' || job.state === 'leased'),
    expired: reviews.filter(job => job.state === 'expired'),
    missing: [...wanted], unexpected,
  }
}

export function reviewReport(db: Store, scope: Scope | Run) {
  const now = db.clock()
  const run = 'id' in scope
  const where = run ? 'e.world=? AND e.run=? AND e.rev<=?' : 'e.world=? AND e.agent=?'
  const args = run ? [scope.world, scope.id, scope.rev] : [scope.world, scope.agent]
  const reviews = db.rows(
    `SELECT j.agent,j.event,j.candidate,c.kind,c.origin,e.policy,j.checker,j.target,
       CASE WHEN c.expires<=? AND j.state IN ('pending','leased') THEN 'expired' ELSE j.state END AS state,
       j.attempts,j.budget,c.expires,max(0,?-e.observedAt) AS ageMs,j.leaseUntil,j.nextDue,j.lastFailure
     FROM review_job j JOIN learning_event e ON e.world=j.world AND e.agent=j.agent AND e.key=j.event
     JOIN candidate c ON c.world=j.world AND c.agent=j.agent AND c.id=j.candidate
     WHERE ${where} ORDER BY e.rowid,j.rowid`, now, now, ...args,
  ) as Review[]
  const feedback = db.rows(
    run ? `SELECT f.result FROM feedback_event f JOIN learning_event e
           ON f.world=e.world AND f.agent=e.agent AND f.event=e.key WHERE ${where} ORDER BY f.rowid`
        : 'SELECT result FROM feedback_event WHERE world=? AND agent=? ORDER BY rowid',
    ...args,
  ).map(row => JSON.parse(row.result) as FeedbackResult)
  return { reviews, feedback }
}
