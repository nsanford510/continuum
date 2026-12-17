import { canonical, compact, ensure, ident, sha, size, str, uid, Store } from './store.ts'
import type { Scope, Value } from './store.ts'
import type { Action, Context, Model, Signal } from './model.ts'
import { Mind } from './memory.ts'
import type { Memory } from './memory.ts'
import { School } from './learn.ts'
import type { Skill } from './learn.ts'
import { execute, validate } from './intent.ts'
import { routes } from './route.ts'
import { commitLearning, declined, inspectLearning, previousReference } from './learning.ts'
import { projectTimeline } from './timeline.ts'
import { declinedParaphrase, guardApplies, interpretClaimQuery } from './applicability.ts'
import type { FrameResult, LearningPolicy, Outcome, Submission, Transition, UseDecisionInput } from './learning.ts'
import { direct } from './direct.ts'
import type { DirectRequest } from './direct.ts'
import { applyFeedback, resumeRepairs } from './feedback.ts'
import type { Feedback } from './feedback.ts'
import { drainReviews } from './review.ts'
import type { Fixtures } from './review.ts'
import { withdraw } from './lineage.ts'

export type Tool = {
  version: string
  description: string
  mode: 'pure' | 'effect'
  run: (input: Value, ctx: { idempotencyKey: string; signal: AbortSignal }) => Promise<Value>
}
export type Role = { mission: string; tools?: string[]; team?: string[]; model?: string }
export type Limits = {
  calls: number
  frames: number
  depth: number
  parallel: number
  contextBytes: number
  deadlineMs: number
  timeoutMs: number
}
export type Host = {
  world: string
  roles: Record<string, Role>
  models: Record<string, Model>
  tools?: Record<string, Tool>
  limits?: Partial<Limits>
  learning?: LearningPolicy
  fixtures?: Fixtures
}
type Effect = {
  id: string
  name: string
  version: string
  input: Value
  digest: string
  expires: number
  approval?: string
}
type Frame = {
  id: string
  agent: string
  parent: string | null
  goal: string
  input: Value
  depth: number
  status:
    | 'ready'
    | 'thinking'
    | 'join'
    | 'approval'
    | 'approved'
    | 'executing'
    | 'uncertain'
    | 'done'
    | 'abstained'
  trace: Signal[]
  action?: Action
  effect?: Effect
  children?: string[]
  result?: Value
  model?: string
  steps: number
  withheld?: boolean
}
export type Job = {
  id: string
  owner: string
  world: string
  rev: number
  frames: Frame[]
  budget: Limits
  spent: number
  created: number
  expires: number
  lease?: { token: string; until: number }
  stopped?: string
  status: string
  policy?: string
  submission?: Submission
}
const actor = (f: Frame) => ({ frame: f.id, agent: f.agent })
const defaultPolicy = 'synthetic-local/1'
type Batch = { frame: Frame; ctx: Context; model: Model }
const caps: Limits = {
  calls: 24,
  frames: 12,
  depth: 3,
  parallel: 3,
  contextBytes: 16000,
  deadlineMs: 600000,
  timeoutMs: 45000,
}
const maximum: Limits = {
  calls: 128,
  frames: 64,
  depth: 6,
  parallel: 8,
  contextBytes: 96000,
  deadlineMs: 7 * 86400000,
  timeoutMs: 180000,
}
function limits(input: Partial<Limits> = {}) {
  const b = { ...caps, ...input }
  for (const key of Object.keys(b) as (keyof Limits)[])
    ensure(Number.isSafeInteger(b[key]) && b[key] > 0 && b[key] <= maximum[key], 'invalid budget ' + key)
  ensure(b.contextBytes >= 2048, 'context budget too small')
  return b
}
const lookup = <T>(map: Record<string, T>, key: string): T => {
  ensure(Object.hasOwn(map, key), 'unknown capability')
  return map[key]
}
const finished = (f: Frame) => f.status === 'done' || f.status === 'abstained'
function status(j: Job) {
  if (j.frames.some((f) => f.status === 'uncertain')) return 'uncertain'
  if (j.frames.some((f) => f.status === 'executing')) return 'executing'
  if (j.stopped) return 'stopped'
  if (finished(j.frames[0])) return j.frames[0].status
  if (j.lease) return 'thinking'
  if (j.frames.some((f) => f.status === 'ready' || f.status === 'approved')) return 'ready'
  return 'approval'
}
const clone = <T>(obj: T): T => JSON.parse(canonical(obj))
// Reserve depth for the enclosing checkpoint, traces and receipts.
function payload(value: unknown, limit: number) {
  const data = canonical(value, 12)
  ensure(size(data) <= limit, 'value exceeds byte limit')
  return data
}
// Keep only protocol fields, including when a provider adds private metadata.
const fields = {
  resolve: ['key'], recall: ['query'], cite: ['memory'], answer: ['value'], abstain: ['reason'],
  note: ['text'], apply: ['contract', 'input'], perform: ['contract', 'version'],
  propose: ['contract', 'program'], compute: ['program', 'input'], delegate: ['tasks'], tool: ['name', 'input'],
} satisfies { [K in Action['op']]: (keyof Extract<Action, { op: K }>)[] }

function journalAction(result: FrameResult, raw: Record<string, Value>, retain: boolean) {
  const op = result.kind
  if (!retain) return { op, withheld: true }
  if (op === 'providerFailure') return { op }
  if (op === 'rejected') return { op, code: result.code }
  if (op === 'delegate') {
    const tasks = raw.tasks as Extract<Action, { op: 'delegate' }>['tasks']
    return { op, tasks: tasks.map(({ agent, goal, input }) => ({ agent, goal, input })) }
  }
  return { op, ...Object.fromEntries(fields[op].map(k => [k, raw[k]])) }
}
// Enforce exhaustive handling at compile time and reject malformed wire data at runtime.
const invalidAction = (_: never) => Error('invalid action')
function rejectionCode(error: unknown) {
  const message = brief(error)
  if (message.startsWith('invalid action')) return 'invalid_action'
  if (message.startsWith('forbidden')) return 'forbidden'
  if (message.startsWith('budget')) return 'budget'
  if (/^(unknown|verified|unavailable)/.test(message)) return 'unavailable'
  return 'invalid_operation'
}
const brief = (e: unknown) =>
  e instanceof Error &&
  /^(expected |invalid |unknown |missing |verified |unavailable |budget |forbidden |cannot |Intent |array |index |instruction |string |value exceeds)/.test(
    e.message,
  )
    ? e.message.slice(0, 150)
    : 'operation rejected'
async function timed<T>(timeout: number, fn: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const cutoff = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Abort listeners can synchronously resolve a reply. Settle the timeout first.
      reject(Error('deadline'))
      controller.abort()
    }, timeout)
  })
  try {
    return await Promise.race([fn(controller.signal), cutoff])
  } finally {
    clearTimeout(timer)
  }
}

function buildUseDecision(
  ctx: Context,
  model: Model,
  reply: { ok: true; action: Record<string, unknown> } | { ok: false },
  result: FrameResult,
): UseDecisionInput | undefined {
  const channel = model.id.startsWith('select/') ? ('selector' as const) : ('controller' as const)
  const offered = [
    ...ctx.memories.hits.map((m) => ({ kind: 'memory', key: m.key, id: m.id })),
    ...ctx.skills.map((s) => ({ kind: 'skill', contract: s.contract, version: s.version, compatible: s.compatible })),
  ]
  const interpretation = { goal: ctx.goal, op: result.kind }
  switch (result.kind) {
    case 'cite':
      return { channel, interpretation, offered, selected: result.memory, pinned: result.memory, outcome: 'cited', verdict: 'pending' }
    case 'perform':
    case 'apply': {
      const requested = reply.ok && typeof reply.action?.version === 'string' ? reply.action.version : result.skill
      return { channel, interpretation, offered, selected: requested, pinned: result.skill, outcome: 'executed', verdict: 'pending' }
    }
    case 'abstain':
      return { channel, interpretation, offered, selected: 'abstain', pinned: 'none', outcome: 'abstained', verdict: 'none' }
    case 'rejected': {
      if (reply.ok) {
        const op = reply.action?.op
        if (op === 'cite' || op === 'perform' || op === 'apply') {
          const selected = String(reply.action.version ?? reply.action.memory ?? reply.action.contract ?? 'unknown')
          const outcome = result.code === 'unavailable' ? ('pin_failed' as const) : ('execution_failed' as const)
          return { channel, interpretation, offered, selected, pinned: 'none', outcome, verdict: 'conflict' }
        }
      }
      return undefined
    }
    default:
      return undefined
  }
}

/** Each actor sees its own memories. Delegation explicitly copies only the brief and JSON input. */
export class Engine {
  db: Store
  host: Host
  constructor(db: Store, host: Host) {
    this.db = db
    this.host = host
    ident(host.world)
    limits(host.limits)
    if (host.learning) {
      str(host.learning.version, 96)
      ensure(host.learning.version !== defaultPolicy, 'reserved policy version')
    }
    for (const [name, r] of Object.entries(host.roles)) {
      ident(name)
      str(r.mission, 1200)
      for (const t of r.tools || []) {
        const d = lookup(host.tools ?? {}, ident(t))
        str(d.description, 512)
        str(d.version, 100)
        ensure(['pure', 'effect'].includes(d.mode), 'invalid tool type')
      }
      for (const a of r.team || []) lookup(host.roles, ident(a))
    }
    if (host.fixtures) {
      for (const [agent, contracts] of Object.entries(host.fixtures)) {
        lookup(host.roles, ident(agent))
        for (const [contract, fixture] of Object.entries(contracts)) {
          ident(contract)
          str(fixture.source, 200)
          str(fixture.version, 100)
          ensure(typeof fixture.check === 'function', 'invalid fixture checker')
        }
      }
    }
    if (!this.db.db.isTransaction) this.review()
  }
  scope(agent: string): Scope {
    lookup(this.host.roles, ident(agent))
    return { world: this.host.world, agent }
  }
  mind(agent: string) {
    return new Mind(this.db, this.scope(agent))
  }
  school(agent: string) {
    return new School(this.db, this.scope(agent))
  }
  direct(agent: string, operationId: string, request: DirectRequest) {
    const out = direct(this.db, this.scope(agent), operationId, request, this.host.learning)
    this.review(agent)
    return out
  }
  feedback(agent: string, event: Feedback) {
    const scope = this.scope(agent)
    const out = this.db.transaction(() => applyFeedback(this.db, scope, event, this.host.learning))
    resumeRepairs(this.db, scope, this.host.learning)
    this.review(agent)
    return out
  }
  withdraw(agent: string, source: string) {
    return withdraw(this.db, this.scope(agent), source)
  }
  review(agent?: string) {
    if (this.db.db.isTransaction) return []
    const agents = agent ? [ident(agent)] : Object.keys(this.host.roles)
    return agents.flatMap((a) => drainReviews(this.db, this.scope(a), this.host.fixtures, this.host.learning,
      { retryDelayMs: 1000 }))
  }
  private role(agent: string) {
    return lookup(this.host.roles, agent)
  }
  private tool(agent: string, name: string) {
    ensure(this.role(agent).tools?.includes(ident(name)), 'forbidden capability')
    return lookup(this.host.tools ?? {}, name)
  }
  private retain(j: Job, f: Frame, phase: Outcome['phase'], observation: unknown) {
    if (f.withheld) return false
    const policy = this.host.learning
    try {
      if (!j.policy || j.policy === (policy?.version ?? defaultPolicy)) {
        if (!policy) return true
        const event = {
          world: j.world,
          agent: f.agent,
          run: j.id,
          frame: f.id,
          goal: f.goal,
          input: f.input,
          phase,
          observation,
          submission: j.submission,
          tool: f.effect && { name: f.effect.name, version: f.effect.version },
        }
        if (policy.retain(clone(event)) === true) return true
      }
    } catch {
      // A faulty host filter cannot authorize retention.
    }
    f.withheld = true
    return false
  }
  private save(j: Job, transition: Transition, outcomes: Outcome[] = []) {
    j.status = status(j)
    j.policy ??= this.host.learning?.version ?? defaultPolicy
    const next = { ...j, rev: j.rev + 1 }
    this.db.transaction(() => {
      const at = this.db.clock()
      const serialized = compact(next, 8_000_000)
      if (!j.rev) {
        const created = this.db.run('INSERT INTO runs VALUES(?,?,?,?)', j.id, j.world, next.rev, serialized)
        ensure(created.changes === 1, 'run write failed')
      } else {
        ensure(
          this.db.run(
            'UPDATE runs SET rev=?,state=? WHERE id=? AND owner=? AND rev=?',
            next.rev,
            serialized,
            j.id,
            j.world,
            j.rev,
          ).changes === 1,
          'concurrent driver',
        )
      }
      const entry = this.db.run(
        'INSERT INTO journal VALUES(?,?,?)',
        j.id,
        next.rev,
        canonical({ at, ...transition, rev: next.rev, status: next.status }),
      )
      ensure(entry.changes === 1, 'journal write failed')
      commitLearning(this.db, next, transition, outcomes, this.host.learning?.version ?? defaultPolicy, at)
    })
    j.rev = next.rev
    return j
  }
  start(agent: string, goal: string, input: Value = null, overrides: Partial<Limits> = {}, submission?: Submission) {
    this.scope(agent)
    str(goal, 4000)
    payload(input, 12000)
    if (submission !== undefined) {
      ensure(submission && ['observation', 'correction'].includes(submission.kind), 'invalid submission')
      str(submission.source, 200)
    }
    const max = limits(this.host.limits),
      budget = limits({ ...max, ...overrides })
    for (const k of Object.keys(budget) as (keyof Limits)[]) ensure(budget[k] <= max[k], 'budget escalation')
    const created = this.db.clock()
    const j: Job = {
      id: uid(),
      owner: agent,
      world: this.host.world,
      budget,
      spent: 0,
      created,
      expires: created + budget.deadlineMs,
      rev: 0,
      status: 'ready',
      policy: this.host.learning?.version ?? defaultPolicy,
      submission: submission ? { kind: submission.kind, source: submission.source } : undefined,
      frames: [
        {
          id: uid(),
          agent,
          parent: null,
          goal,
          input: clone(input),
          status: 'ready',
          trace: [],
          depth: 0,
          steps: 0,
        },
      ],
    }
    return this.save(j, { kind: 'started', detail: { agent, goal, submission: j.submission } })
  }
  read(id: string): Job {
    const r = this.db.rows('SELECT state FROM runs WHERE id=? AND owner=?', id, this.host.world)[0]
    ensure(r, 'unknown run')
    return JSON.parse(r.state)
  }
  journal(id: string) {
    this.read(id)
    return this.db
      .rows('SELECT body FROM journal WHERE run=? ORDER BY seq', id)
      .map((r) => JSON.parse(r.body))
  }
  /** Privileged read-only inspection. Never included in a model context or a capsule. */
  timeline(agent: string, id: string) {
    this.scope(agent)
    return this.db.transaction(() => {
      const j = this.read(id)
      ensure(j.owner === agent, 'unknown run')
      return projectTimeline(inspectLearning(this.db, j), agent, j.status)
    })
  }
  /** Privileged read-only inspection. Never included in a model context or a capsule. */
  learning(id: string) {
    return inspectLearning(this.db, this.read(id))
  }
  pending(id: string) {
    return this.read(id)
      .frames.filter((f) => f.status === 'approval' || f.status === 'uncertain' || f.status === 'executing')
      .map((f) => ({ status: f.status, agent: f.agent, frame: f.id, ...f.effect }))
  }
  private eligible(f: Frame, version: string, kind: 'fact' | 'skill', actualInput: Value = f.input) {
    if (kind === 'skill') {
      const skill = this.db.get<Skill>(this.scope(f.agent), 'skill', version)
      if (!skill || (skill.guard && !guardApplies(skill.guard, skill.contract, skill.description, f.goal, actualInput).ok))
        return false
    } else {
      const mind = this.mind(f.agent)
      const record = this.db.get<Memory>(mind.who, 'memory', version)
      if (record?.kind === 'fact' && f.input === null && declinedParaphrase(this.db, mind.who,
        this.host.learning?.version ?? defaultPolicy, version, record.claim?.subject ?? record.key, f.goal)) return false
      if (record?.claim) {
        // A one-value citation can only satisfy a single, unambiguous slot.
        if (size(f.goal) > 2000) return false
        const schema = mind.claimSchema()
        const queries = interpretClaimQuery(f.goal, { subjects: schema.subjects,
          properties: schema.properties.map(name => ({ name })),
          boundaries: schema.boundaries.map(name => ({ name })) })
        if (queries.length !== 1) return false
        const slot = mind.resolveClaim(queries[0])
        if (slot.status !== 'known' || slot.memoryId !== version) return false
      }
    }
    return !declined(this.db, this.scope(f.agent), this.host.learning?.version ?? defaultPolicy,
      f.goal, f.input, version, kind)
  }
  private context(j: Job, f: Frame): Context {
    const role = this.role(f.agent),
      max = j.budget.contextBytes
    const ctx: Context = {
      agent: f.agent,
      mission: role.mission,
      goal: f.goal,
      input: f.input,
      memories: { hits: [], conflicts: [], bytes: 0 },
      observations: [],
      omitted: f.trace.length,
      tools: (role.tools || []).map((name) => {
        const t = this.tool(f.agent, name)
        return { name, description: t.description, approval: t.mode === 'effect' }
      }),
      team: (role.team || []).map((agent) => ({ agent, mission: this.role(agent).mission })),
      skills: [],
      remaining: j.budget.calls - j.spent,
    }
    const free = () => max - size(canonical(ctx))
    ensure(free() > 128, 'budget insufficient for original task')
    const available = free()
    // Keep the task intact, then reserve room for the newest tool result and evidence.
    for (const x of f.trace.toReversed()) {
      ctx.observations.unshift(x)
      if (free() < available * 0.32) {
        ctx.observations.shift()
        if (!ctx.observations.length) {
          const preview = canonical(x.result).slice(0, Math.floor(free() / 5))
          const clipped = { op: x.op, result: { preview, partial: true } }
          ctx.observations.push(clipped)
          if (free() < 128) ctx.observations.pop()
        }
        break
      }
      ctx.omitted--
    }
    const school = this.school(f.agent),
      catalog = school.catalog().slice(0, 64).filter(s => this.eligible(f, s.id, 'skill'))
    const compatible = routes(
      school,
      f.input,
      catalog.map((c) => c.contract),
      f.goal,
    ).candidates.map((c) => c.contract)
    for (const { contract, description, id } of catalog.sort(
      (a, b) => Number(compatible.includes(b.contract)) - Number(compatible.includes(a.contract)),
    )) {
      ctx.skills.push({ contract, description, version: id, compatible: compatible.includes(contract) })
      if (free() < available * 0.2) {
        ctx.skills.pop()
        break
      }
    }
    if (free() > 160) {
      const query = f.goal + (f.input === null ? '' : ' ' + canonical(f.input).slice(0, 1200))
      ctx.memories = this.mind(f.agent).recall(query, {
        maxBytes: Math.min(8192, free() - 80),
        automatic: true,
      })
      ctx.memories.hits = ctx.memories.hits.filter(m => this.eligible(f, m.id, 'fact'))
    }
    ensure(free() >= 0, 'budget overflow')
    return ctx
  }
  private settle(j: Job) {
    const outcomes: Outcome[] = []
    for (const p of j.frames.toReversed()) {
      if (p.status !== 'join' || !p.children) continue
      const children = p.children.map((id) => j.frames.find((f) => f.id === id)!)
      if (!children.every(finished)) continue
      if (children.some(c => c.withheld)) p.withheld = true
      const reports = children.map(f => ({ agent: f.agent, status: f.status, value: f.result ?? null }))
      const retain = this.retain(j, p, 'join', reports)
      const result = retain ? reports : children.map(f => ({ agent: f.agent, status: f.status, withheld: true }))
      p.trace.push({ op: 'delegate', result })
      p.status = 'ready'
      outcomes.push({ ...actor(p), phase: 'join', retain, children: children.map(c => c.id) })
      delete p.children
    }
    return outcomes
  }
  private reduce(j: Job, f: Frame, a: Action, retain: boolean, batch: Outcome[]): FrameResult {
    const agent = f.agent,
      school = this.school(agent)
    const previous = (kind: 'note' | 'propose', content: unknown) =>
      previousReference(this.db, school.who, j.policy ?? defaultPolicy, batch, kind, content)
    const observe = (result: unknown) => {
      f.trace.push({ op: a.op, result: JSON.parse(compact(result, 65536)) })
      f.status = 'ready'
    }
    switch (a.op) {
      case 'cite': {
        const row = this.context(j, f).memories.hits.find((m) => m.id === a.memory && m.kind === 'fact')
        ensure(row, 'unknown fact')
        const current = this.mind(agent).resolve(row.key)
        ensure(current.state === 'known' && current.evidence.includes(row.id), 'unavailable fact version')
        f.trace.push({ op: 'cite', result: { memory: row.id, source: current.source } })
        f.result = current.value
        f.status = 'done'
        return { kind: a.op, memory: row.id }
      }
      case 'perform': {
        ensure(retain, 'forbidden durable receipt')
        str(a.version, 100)
        ensure(this.eligible(f, a.version, 'skill'), 'previously declined use')
        ensure(routes(school, f.input, [a.contract]).state === 'unique', 'invalid input shape')
        const receipt = school.apply(a.contract, f.input, a.version)
        f.trace.push({ op: 'perform', result: { receipt: receipt.id, skill: receipt.skill } })
        f.result = receipt.output
        f.status = 'done'
        return { kind: a.op, receipt: receipt.id, skill: receipt.skill, input: f.input }
      }
      case 'answer':
      case 'abstain': {
        const output = a.op === 'answer' ? a.value : str(a.reason, 1000)
        compact(output, 14000)
        f.status = a.op === 'answer' ? 'done' : 'abstained'
        f.result = output
        return a.op === 'answer' ? { kind: a.op, value: output } : { kind: a.op }
      }
      case 'recall': {
        const found = this.mind(agent).recall(a.query, {
            maxBytes: Math.min(8192, j.budget.contextBytes / 2),
            notes: retain,
        })
        found.hits = found.hits.filter(m => this.eligible(f, m.id, 'fact'))
        observe(found)
        return { kind: a.op }
      }
      case 'resolve': {
        const found = this.mind(agent).resolve(a.key)
        observe(found.evidence.some(id => !this.eligible(f, id, 'fact')) ? { state: 'unknown', evidence: [] } : found)
        return { kind: a.op }
      }
      case 'note': {
        const text = str(a.text, 512)
        let ref: string | undefined
        if (retain) {
          const mind = this.mind(agent)
          ref = previous(a.op, text)
          if (ref) ensure(mind.valid(ref), 'unavailable note')
          else ref = mind.note(text, 'run.' + j.id).id
        }
        observe(ref ? { id: ref, provisional: true } : { withheld: true })
        return { kind: a.op, ref, content: text }
      }
      case 'apply': {
        ensure(retain, 'forbidden durable receipt')
        const active = school.current(a.contract)
        ensure(active && this.eligible(f, active.id, 'skill', a.input), 'unavailable method for this request')
        const r = school.apply(a.contract, a.input)
        observe({ receipt: r.id, skill: r.skill, output: r.output })
        return { kind: a.op, receipt: r.id, skill: r.skill, input: a.input }
      }
      case 'compute':
        observe(execute(a.program, a.input))
        return { kind: a.op }
      case 'propose': {
        if (!retain) {
          ident(a.contract)
          validate(a.program)
        }
        const content = [a.contract, a.program]
        const ref = retain
          ? previous(a.op, content) ?? school.propose(a.contract, a.program, 'run.' + j.id).id
          : undefined
        observe(ref ? { proposal: ref, promoted: false } : { withheld: true })
        return { kind: a.op, ref, content }
      }
      case 'delegate': {
        ensure(
          Array.isArray(a.tasks) &&
            a.tasks.length > 0 &&
            a.tasks.length <= 8 &&
            f.depth < j.budget.depth &&
            a.tasks.length + j.frames.length <= j.budget.frames,
          'budget for delegates exhausted',
        )
        const branches = a.tasks.map(({ agent, goal, input }): Frame => {
          ensure(this.role(f.agent).team?.includes(ident(agent)), 'forbidden delegation')
          str(goal, 4000)
          compact(input, 12000)
          return {
            agent,
            goal,
            input,
            depth: f.depth + 1,
            steps: 0,
            parent: f.id,
            withheld: f.withheld,
            id: uid(),
            status: 'ready',
            trace: [],
          }
        })
        j.frames.push(...branches)
        f.children = branches.map((b) => b.id)
        f.status = 'join'
        return { kind: a.op }
      }
      case 'tool': {
        const t = this.tool(agent, a.name)
        compact(a.input, 12000)
        const intent = { id: uid(), name: a.name, input: a.input, version: t.version, expires: j.expires }
        f.effect = { ...intent, digest: sha(canonical({ intent, run: j.id, agent })) }
        f.status = t.mode === 'effect' ? 'approval' : 'approved'
        return { kind: a.op, effect: intent.id }
      }
      default:
        throw invalidAction(a)
    }
  }
  private applyAction(j: Job, f: Frame, raw: unknown, retain: boolean, batch: Outcome[]): FrameResult {
    const before = clone(f),
      length = j.frames.length
    this.db.db.exec('SAVEPOINT action')
    try {
      const action = JSON.parse(compact(raw, 24000))
      ensure(action && typeof action.op === 'string', 'invalid action shape')
      const result = this.reduce(j, f, action, retain, batch)
      this.db.db.exec('RELEASE action')
      return result
    } catch (e) {
      this.db.db.exec('ROLLBACK TO action; RELEASE action')
      if (e instanceof Error && 'code' in e && String(e.code).startsWith('ERR_SQLITE')) throw e
      j.frames.length = length
      j.frames[j.frames.indexOf(f)] = {
        ...before,
        status: 'ready',
        trace: [...before.trace, { op: 'rejected', result: brief(e) }],
      }
      // An invalid proposal never survives its savepoint as a proposal.
      return { kind: 'rejected', code: rejectionCode(e) }
    }
  }
  /** The host, never a sampled model action, supplies this digest. */
  decideEffect(id: string, digest: string, allow: boolean) {
    const out = this.db.transaction(() => {
      const j = this.read(id)
      const frame = j.frames.find((f) => f.status === 'approval' && f.effect?.digest === digest)
      ensure(frame?.effect && !j.stopped && j.expires > this.db.clock(), 'unknown, expired or spent approval')
      const detail = { ...actor(frame), id: frame.effect.id, digest }
      if (allow) {
        const t = this.tool(frame.agent, frame.effect.name)
        ensure(t.version === frame.effect.version && t.mode === 'effect', 'tool changed since request')
        frame.effect.approval = digest
        frame.status = 'approved'
        return this.save(j, { kind: 'approved', detail })
      }
      frame.trace.push({ op: 'tool', result: { denied: true, name: frame.effect.name } })
      const retain = this.retain(j, frame, 'denied', null)
      delete frame.effect
      frame.status = 'ready'
      return this.save(j, { kind: 'denied', detail }, [
        { ...actor(frame), phase: 'denied', effect: detail.id, retain },
      ])
    })
    this.review()
    return out
  }
  private uncertain(j: Job, f: Frame, expired: boolean) {
    const id = f.effect!.id
    delete j.lease
    f.status = 'uncertain'
    const retain = this.retain(j, f, 'uncertain', null)
    return this.save(j, { kind: 'uncertain', detail: { ...actor(f), id, expired } }, [
      { ...actor(f), phase: 'uncertain', effect: id, retain },
    ])
  }
  private async dispatch(j: Job, f: Frame) {
    const e = f.effect!
    let tool: Tool
    try {
      tool = this.tool(f.agent, e.name)
      ensure(
        tool.version === e.version &&
          ((tool.mode === 'pure' && !e.approval) || (tool.mode === 'effect' && e.approval === e.digest)),
        'capability changed',
      )
    } catch {
      f.status = 'ready'
      f.trace.push({ op: 'tool', result: { denied: true } })
      const retain = this.retain(j, f, 'revoked', null)
      delete f.effect
      return this.save(j, { kind: 'revoked', detail: { ...actor(f), id: e.id } }, [
        { ...actor(f), phase: 'revoked', effect: e.id, retain },
      ])
    }
    f.status = 'executing'
    const timeout = Math.max(1, Math.min(j.budget.timeoutMs, j.expires - this.db.clock()))
    j.lease = { token: uid(), until: this.db.clock() + timeout + 5000 }
    this.save(j, { kind: 'dispatched', detail: { ...actor(f), id: e.id, name: e.name, digest: e.digest } })
    let result: Value
    let failed = false
    const mode = tool.mode
    try {
      result = await timed(timeout, (signal) => tool.run(clone(e.input), { signal, idempotencyKey: e.id }))
      payload(result, 24000)
    } catch {
      if (mode === 'effect') return this.uncertain(j, f, false)
      failed = true
      result = { error: 'pure tool failed' }
    }
    // A failed receipt transaction leaves "dispatched" intact. Never retry the callback here.
    if (this.db.clock() >= j.lease.until) return this.uncertain(j, f, true)
    return this.receipt(j, f, result, 'returned', failed)
  }
  private receipt(j: Job, f: Frame, result: Value, kind: 'returned' | 'reconciled', failed = false) {
    const e = f.effect!
    payload(result, 24000)
    f.trace.push({ op: 'tool', result: { name: e.name, id: e.id, output: result } })
    f.status = 'ready'
    const retain = this.retain(j, f, 'result', result)
    delete f.effect
    delete j.lease
    return this.save(j, { kind, detail: { ...actor(f), id: e.id, result } }, [
      { ...actor(f), phase: 'result', effect: e.id, retain, name: e.name, version: e.version,
        input: e.input, output: result, failed },
    ])
  }
  reconcile(id: string, effectId: string, confirmedResult: Value) {
    const j = this.read(id),
      frame = j.frames.find((f) => f.status === 'uncertain' && f.effect?.id === effectId)
    ensure(frame, 'unknown ambiguous action')
    const out = this.receipt(j, frame, confirmedResult, 'reconciled')
    this.review()
    return out
  }
  cancel(id: string) {
    const j = this.read(id)
    ensure(
      !['done', 'stopped', 'uncertain', 'executing', 'abstained'].includes(j.status),
      'cannot cancel this run',
    )
    delete j.lease
    j.stopped = 'cancelled'
    return this.save(j, { kind: 'cancelled', detail: {} })
  }
  private recover(j: Job) {
    const executing = j.frames.find(f => f.status === 'executing')
    if (executing) return this.uncertain(j, executing, true)
    for (const f of j.frames) if (f.status === 'thinking') f.status = 'ready'
    delete j.lease
    return this.save(j, { kind: 'leaseExpired', detail: {} })
  }
  async step(id: string): Promise<Job> {
    let j = this.read(id)
    const at = this.db.clock()
    if (j.lease) {
      if (j.lease.until > at) return j
      const recovered = this.recover(j)
      this.review()
      return recovered
    }
    if (['done', 'abstained', 'stopped', 'uncertain'].includes(j.status)) return j
    if (at >= j.expires) {
      j.stopped = 'deadline'
      const stopped = this.save(j, { kind: 'expired', detail: {} })
      this.review()
      return stopped
    }
    const approved = j.frames.find((f) => f.status === 'approved')
    if (approved) {
      const dispatched = await this.dispatch(j, approved)
      this.review()
      return dispatched
    }
    const slots = Math.min(j.budget.parallel, j.budget.calls - j.spent)
    if (!slots) {
      j.stopped = 'model call budget'
      const exhausted = this.save(j, { kind: 'exhausted', detail: {} })
      this.review()
      return exhausted
    }
    const ready = j.frames
      .filter((f) => f.status === 'ready')
      .sort((a, b) => a.steps - b.steps)
      .slice(0, slots)
    if (!ready.length) return j
    const batch: Batch[] = ready.map((frame) => {
      const role = this.role(frame.agent)
      const model = lookup(this.host.models, role.model ?? 'default')
      return { frame, ctx: this.context(j, frame), model }
    })
    for (const { frame, model } of batch) {
      frame.status = 'thinking'
      frame.model = str(model.id, 200)
      frame.steps++
    }
    const timeout = Math.max(1, Math.min(j.budget.timeoutMs, j.expires - at)),
      token = uid()
    j.spent += batch.length
    j.lease = { token, until: at + timeout + 5000 }
    this.save(j, {
      kind: 'reserved',
      detail: batch.map(({ frame, model, ctx }) => ({
        frame: frame.id,
        model: model.id,
        agent: frame.agent,
        contextHash: sha(canonical(ctx)),
        used: ctx.memories.hits.map((x) => x.id),
        bytes: size(canonical(ctx)),
      })),
    })
    const replies = await Promise.all(
      batch.map(async ({ model, ctx }) => {
        try {
          const result = await timed(timeout, (s) => model.decide(clone(ctx), s))
          return { ok: true as const, action: JSON.parse(payload(result, 24000)) }
        } catch {
          return { ok: false as const }
        }
      }),
    )
    const committed = this.db.transaction(() => {
      j = this.read(id)
      if (j.lease?.token !== token) return j
      const now = this.db.clock()
      if (j.expires <= now) {
        delete j.lease
        j.stopped = 'deadline'
        return this.save(j, { kind: 'expired', detail: {} })
      }
      if (j.lease.until <= now) return this.recover(j)
      delete j.lease
      const waiting = j.frames.filter(f => f.status === 'join')
      const steps: Extract<Transition, { kind: 'checkpoint' }>['detail'] = batch.map(({ frame, model }) => ({
        ...actor(frame), model: model.id, action: undefined,
      }))
      const outcomes: Outcome[] = []
      for (const [i, { frame, ctx, model }] of batch.entries()) {
        const current = j.frames.find((f) => f.id === frame.id)!
        ensure(current.status === 'thinking' && current.agent === frame.agent, 'invalid reservation')
        const reply = replies[i]
        const retain = this.retain(j, current, 'frame', reply.ok ? reply.action : null)
        let result: FrameResult
        if (!reply.ok) {
          current.status = 'ready'
          current.trace.push({ op: 'error', result: 'model unavailable or invalid JSON' })
          if (current.trace.slice(-2).filter((x) => x.op === 'error').length === 2) {
            current.status = 'abstained'
            current.result = 'two consecutive provider failures'
          }
          result = { kind: 'providerFailure' }
        } else result = this.applyAction(j, current, reply.action, retain, outcomes)
        // A savepoint rollback replaces the old frame object.
        const live = j.frames.find(f => f.id === frame.id)!
        ensure(live.status !== 'thinking', 'missing frame outcome')
        steps[i].action = journalAction(result, reply.ok ? reply.action : {}, retain)
        const submission = !live.parent ? j.submission : undefined
        if (submission) delete j.submission
        const decision = retain ? buildUseDecision(ctx, model, reply, result) : undefined
        outcomes.push({ ...actor(live), phase: 'frame', result, retain, submission, goal: live.goal, input: live.input, decision })
      }
      outcomes.push(...this.settle(j))
      const joins = waiting.filter(p => p.status === 'ready').map(actor)
      return this.save(j, { kind: 'checkpoint', detail: steps, joins }, outcomes)
    })
    this.review()
    return committed
  }
  /** Advance until terminal, awaiting input, or leased to another driver. Safe across restarts. */
  async drive(id: string) {
    let job: Job
    do {
      job = await this.step(id)
    } while (job.status === 'ready')
    return job
  }
}
