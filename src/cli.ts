/** Private host control plane. Never bind this stream to an untrusted network or model. */
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import {
  Store,
  OpenAIModel,
  Engine,
  Practice,
  scopeKey,
  opSet,
  size,
  ensure,
  dispatch,
  routes,
  execute,
  canonical,
  resolveClaimsQuery,
  resolveClaimsTyped,
} from './index.ts'
import type { Scope, Role, Model } from './index.ts'
import { selector } from './selector.ts'

const { values: v } = parseArgs({
  options: {
    db: { type: 'string', default: ':memory:' },
    world: { type: 'string', default: 'local' },
    agent: { type: 'string', default: 'main' },
    url: { type: 'string' },
    model: { type: 'string' },
    team: { type: 'string' },
    help: { type: 'boolean' },
    select: { type: 'boolean' },
  },
})
if (v.help) {
  console.log(
    'node src/cli.ts --db ./agent.db --world local --agent main [--team scout,critic] [--url http://127.0.0.1:8080/v1 --model name] [--select]',
  )
  console.log('One host JSON request per line. Start with {"op":"describe"}.')
  process.exit(0)
}
const s: Scope = { world: v.world, agent: v.agent }
scopeKey(s)
const db = new Store(v.db)
const models: Record<string, Model> = {}
if (v.url && v.model) {
  const model = new OpenAIModel({ id: v.model, baseURL: v.url, key: process.env.CONTINUUM_API_KEY })
  models.default = v.select ? selector(model) : model
}
const members = v.team?.split(',').filter(Boolean) ?? []
const roles: Record<string, Role> = Object.fromEntries(
  members.map((m) => [
    m,
    { mission: 'Complete only the assigned subtask. Return the result with uncertainty.' },
  ]),
)
roles[s.agent] = {
  team: members,
  mission: 'Pursue the given task within the supplied capabilities. Abstain if evidence is missing.',
}
const engine = new Engine(db, { world: s.world, roles, models })
const ops = {
  describe: '',
  observe: 'observation, correct?',
  qualify: 'memory, requiresAny, source',
  resolve: 'key, kind?, at?',
  recall: 'query, options?',
  rate: 'memory, helpful',
  retire: 'memory',
  consolidate: 'keep?',
  teach: 'contract, split, cases, source',
  propose: 'contract, program, source',
  evaluate: 'contract, description, proposal?',
  apply: 'contract, input, version?',
  grade: 'receipt, expected, source',
  practice: 'exercise, input, expected, receipt?',
  rehearse: 'exercise',
  catalog: '',
  compute: 'program, input',
  routes: 'input, allowed, query?',
  dispatch: 'input, allowed',
  direct: 'operationId, request',
  feedback: 'event',
  withdraw: 'source',
  start: 'goal, input?, limits?, submission?',
  step: 'run',
  drive: 'run',
  status: 'run',
  journal: 'run',
  learning: 'run',
  timeline: 'run',
  claims: 'query OR slots, operationId?, vocabulary?',
  cancel: 'run',
  pack: '',
  restore: 'capsule, trustedDigest',
}
async function request(r: Record<string, any>) {
  const agent = r.agent ?? s.agent,
    who = engine.scope(agent)
  const mind = engine.mind(agent),
    school = engine.school(agent),
    practice = new Practice(school)
  switch (r.op) {
    case 'describe':
      return {
        name: 'continuum',
        version: 1,
        scope: who,
        agents: Object.keys(roles),
        models: Object.keys(models),
        ops,
        intent: opSet,
      }
    case 'observe':
      return mind.observe(r.observation, r.correct === true)
    case 'qualify':
      return mind.qualify(r.memory, r.requiresAny, r.source)
    case 'resolve':
      return mind.resolve(r.key, r.kind, r.at)
    case 'recall':
      return mind.recall(r.query, r.options)
    case 'retire':
      return mind.retire(r.memory)
    case 'rate':
      return mind.rate(r.memory, r.helpful === true)
    case 'consolidate':
      return mind.consolidate(r.keep)
    case 'teach':
      return school.teach(r.contract, r.split, r.cases, r.source, r.depends)
    case 'propose':
      return school.propose(r.contract, r.program, r.source, r.depends)
    case 'evaluate':
      return school.evaluate(r.contract, r.description, r.proposal)
    case 'apply':
      return school.apply(r.contract, r.input, r.version)
    case 'grade':
      return school.grade(r.receipt, r.expected, r.source)
    case 'practice':
      return practice.review(r.exercise, r.input, r.expected, r.receipt)
    case 'rehearse':
      return practice.rehearse(r.exercise)
    case 'catalog':
      return school.catalog()
    case 'routes':
      return routes(school, r.input, r.allowed, r.query)
    case 'dispatch':
      return dispatch(school, r.input, r.allowed)
    case 'direct':
      return engine.direct(agent, r.operationId, r.request)
    case 'feedback':
      return engine.feedback(agent, r.event)
    case 'withdraw':
      return engine.withdraw(agent, r.source)
    case 'compute':
      return execute(r.program, r.input)
    case 'start':
      return engine.start(agent, r.goal, r.input, r.limits, r.submission)
    case 'step':
    case 'drive':
      ensure(models.default, 'provide --url and --model')
      return r.op === 'step' ? engine.step(r.run) : engine.drive(r.run)
    case 'status':
      return engine.read(r.run)
    case 'journal':
      return engine.journal(r.run)
    case 'learning':
      return engine.learning(r.run)
    case 'timeline':
      return engine.timeline(agent, r.run)
    case 'claims':
      ensure((typeof r.query === 'string') !== Array.isArray(r.slots), 'supply query or slots')
      return Array.isArray(r.slots)
        ? resolveClaimsTyped(db, who, r.slots, { operationId: r.operationId })
        : resolveClaimsQuery(db, who, r.query, r.vocabulary, { operationId: r.operationId })
    case 'cancel':
      return engine.cancel(r.run)
    case 'pack':
      return db.pack(who)
    case 'restore':
      return db.restore(who, r.capsule, r.trustedDigest)
    default:
      throw Error('unknown operation')
  }
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
try {
  for await (const line of input) {
    if (!line.trim()) continue
    let id: unknown = null
    try {
      ensure(size(line) < 32_000_000, 'host message too large')
      const v = JSON.parse(line)
      id = typeof v?.id === 'string' || typeof v?.id === 'number' ? v.id : null
      const result = await request(v)
      console.log(canonical({ id, ok: true, result: result ?? null }))
    } catch (e) {
      console.log(
        canonical({
          id,
          ok: false,
          error: e instanceof SyntaxError ? 'invalid JSON' : String((e as Error).message).slice(0, 200),
        }),
      )
    }
  }
} finally {
  db.close()
}
