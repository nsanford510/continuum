import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { unlinkSync } from 'node:fs'
import { Engine, Store, uid, OpenAIModel, workersAI } from '../src/index.ts'
import type { Host, Model, Context, Tool } from '../src/index.ts'
const host = (decide: Model['decide'], tool?: Tool): Host => ({
  world: 'testing',
  models: { default: { id: 'first', decide } },
  roles: {
    lead: { mission: 'coordinate', team: ['east', 'west'], tools: tool ? ['deliver'] : [] },
    east: { mission: 'analyze' },
    west: { mission: 'review' },
  },
  tools: tool ? { deliver: tool } : {},
})
const act = (value: any) => ({ op: 'answer', value })
const effect = (run: Tool['run']): Tool => ({
  version: '1',
  description: 'write to a test sink',
  mode: 'effect',
  run,
})
const toolQuery = async (c: Context) =>
  c.observations.length ? act(c.observations[0]) : { op: 'tool', name: 'deliver', input: { document: 1 } }

test('parallel specialists receive only their assigned inputs and join in declared order', async () => {
  let active = 0,
    max = 0
  const e = new Engine(
    new Store(),
    host(async (c) => {
      if (c.agent === 'lead') {
        if (c.observations.length) return act(c.observations[0].result)
        return {
          op: 'delegate',
          tasks: ['east', 'west'].map((agent) => ({ agent, goal: 'describe aurora', input: agent })),
        }
      }
      assert(!JSON.stringify(c).includes('secret'))
      assert.equal(c.input, c.agent)
      active++
      max = Math.max(active, max)
      await pause(c.agent === 'east' ? 25 : 5)
      active--
      return act(c.agent)
    }),
  )
  e.mind('lead').observe({ kind: 'fact', key: 'aurora', source: 'demo', text: 'secret' })
  const j = await e.drive(e.start('lead', 'describe aurora', 'secret').id)
  assert.equal(j.spent, 4)
  assert.equal(max, 2)
  assert.deepEqual(
    j.frames[0].result,
    ['east', 'west'].map((agent) => ({ agent, status: 'done', value: agent })),
  )
})
test('a durable tool checkpoint survives a process restart and model swap', async () => {
  const file = join(tmpdir(), 'continuum-' + uid() + '.sqlite')
  const seen: string[] = []
  const sink = effect(async (input, ctx) => {
    seen.push(ctx.idempotencyKey)
    return input
  })
  const env = host(toolQuery, sink)
  let db = new Store(file),
    e = new Engine(db, env)
  const id = e.start('lead', 'send').id
  assert.equal((await e.drive(id)).status, 'approval')
  assert.equal(seen.length, 0)
  const ticket = e.pending(id)[0]
  assert.throws(() => e.decideEffect(id, 'wrong', true))
  db.close()
  db = new Store(file)
  env.models.default.id = 'new-model'
  e = new Engine(db, env)
  e.decideEffect(id, ticket.digest!, true)
  assert.throws(() => e.decideEffect(id, ticket.digest!, true))
  assert.equal((await e.drive(id)).status, 'done')
  assert.equal((await e.drive(id)).status, 'done')
  assert.deepEqual(seen, [ticket.id])
  assert.deepEqual(
    e
      .journal(id)
      .filter((x) => x.kind === 'reserved')
      .map((x) => x.detail[0].model),
    ['first', 'new-model'],
  )
  db.close()
  unlinkSync(file)
})
test('uncertain external writes wait for reconciliation and cannot auto-repeat', async () => {
  let n = 0
  const e = new Engine(
    new Store(),
    host(
      toolQuery,
      effect(async () => {
        n++
        throw Error('response lost')
      }),
    ),
  )
  const { id } = e.start('lead', 'send')
  await e.drive(id)
  const t = e.pending(id)[0]
  e.decideEffect(id, t.digest!, true)
  assert.equal((await e.drive(id)).status, 'uncertain')
  assert.equal((await e.drive(id)).status, 'uncertain')
  assert.throws(() => e.reconcile(id, 'other', false))
  e.reconcile(id, t.id!, { providerReceipt: 7 })
  assert.equal((await e.drive(id)).status, 'done')
  assert.equal(n, 1)
})
test('a revoked tool cannot be dispatched even with a prior approval', async () => {
  let n = 0
  const config = host(
    toolQuery,
    effect(async () => ++n),
  )
  const e = new Engine(new Store(), config)
  const id = e.start('lead', 'test').id
  await e.drive(id)
  e.decideEffect(id, e.pending(id)[0].digest!, true)
  config.roles.lead.tools = []
  const done = await e.drive(id)
  assert.equal(n, 0)
  assert.match(JSON.stringify(done.frames[0].result), /denied/)
})
test('denial is final for the pending action', async () => {
  const e = new Engine(
    new Store(),
    host(
      toolQuery,
      effect(async () => false),
    ),
  )
  const { id } = e.start('lead', 'test')
  await e.drive(id)
  const digest = e.pending(id)[0].digest!
  e.decideEffect(id, digest, false)
  assert.throws(() => e.decideEffect(id, digest, true))
  assert.equal((await e.drive(id)).status, 'done')
})
test('a leased model turn is charged once and a cancelled reply is discarded', async () => {
  let finish!: (result: unknown) => void,
    calls = 0
  const e = new Engine(
    new Store(),
    host(async () => {
      calls++
      return new Promise((r) => {
        finish = r
      })
    }),
  )
  const { id } = e.start('lead', 'work')
  const p = e.step(id)
  assert.equal((await e.drive(id)).status, 'thinking')
  assert.equal(calls, 1)
  e.cancel(id)
  finish(act('discard'))
  assert.equal((await p).status, 'stopped')
  assert.equal(e.mind('lead').all().length, 0)
})
test('lease expiry on a model turn permits retry without accepting a late answer', async () => {
  let now = 1,
    finish!: (result: unknown) => void
  const db = new Store(':memory:', () => now)
  const e = new Engine(
    db,
    host(
      async () =>
        new Promise((r) => {
          finish = r
        }),
    ),
  )
  const { id } = e.start('lead', 'recovery')
  const p = e.step(id)
  now += 60000
  const other = new Engine(
    db,
    host(async () => act('second')),
  )
  const recovered = await other.drive(id)
  assert.equal(recovered.spent, 2)
  finish(act('first'))
  assert.equal((await p).frames[0].result, 'second')
})
test('expired external dispatch is uncertain after restart', async () => {
  let now = 10,
    finish!: (v: string) => void
  const db = new Store(':memory:', () => now)
  const e = new Engine(
    db,
    host(
      toolQuery,
      effect(
        async () =>
          new Promise<string>((r) => {
            finish = r
          }),
      ),
    ),
  )
  const { id } = e.start('lead', 'simulate crash')
  await e.drive(id)
  e.decideEffect(id, e.pending(id)[0].digest!, true)
  const p = e.step(id)
  now += 90000
  assert.equal((await e.step(id)).status, 'uncertain')
  finish('late')
  await assert.rejects(p, /concurrent driver/)
  assert.equal(e.read(id).status, 'uncertain')
})
test('models cannot bypass budgets, policy, or self-promote proposed code', async () => {
  const actions: any[] = [
    { op: 'teach' },
    { op: 'approve' },
    { op: 'tool', name: 'unknown', input: null },
    {
      op: 'delegate',
      tasks: [
        { agent: 'east', goal: 'ok', input: null },
        { agent: 'outsider', goal: 'no', input: null },
      ],
    },
    { op: 'propose', contract: 'rev', program: [['reverse']] },
  ]
  const e = new Engine(
    new Store(),
    host(async () => actions.shift()),
  )
  assert.throws(() => e.start('lead', 'more', null, { calls: 100 }))
  const j = await e.drive(e.start('lead', 'work', null, { calls: 5 }).id)
  assert.equal(j.spent, 5)
  assert.equal(j.frames.length, 1)
  assert.equal(j.stopped, 'model call budget')
  assert.equal(e.school('lead').catalog().length, 0)
  assert.equal(e.db.list(e.scope('lead'), 'proposal').length, 1)
  assert.equal(j.frames[0].trace.filter((x) => x.op === 'rejected').length, 4)
})
test('driver rechecks scope and the provider adapter emits constrained requests', async () => {
  const db = new Store()
  const e = new Engine(
    db,
    host(async () => act(1)),
  )
  const { id } = e.start('lead', 'test')
  const other = new Engine(db, { ...e.host, world: 'remote' })
  assert.throws(() => other.read(id), /unknown run/)
  assert.throws(() => new OpenAIModel({ id: 'test', baseURL: 'http://example.org' }))
  const binding = workersAI(
    {
      async run(_model, input) {
        assert.match(JSON.stringify(input), /JSON action/)
        return { response: JSON.stringify(act(9)) }
      },
    },
    'test',
  )
  e.host.models.default = binding
  assert.equal((await e.drive(id)).frames[0].result, 9)
})
test('unavailable model stops after two attempts, bounded by the global budget', async () => {
  const e = new Engine(
    new Store(),
    host(async () => {
      throw Error('outage')
    }),
  )
  const result = await e.drive(e.start('lead', 'hi').id)
  assert.equal(result.status, 'abstained')
  assert.equal(result.spent, 2)
})
