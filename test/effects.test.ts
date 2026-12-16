import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { Engine, Store } from '../src/index.ts'
import type { Host, Tool } from '../src/index.ts'

async function request(t: TestContext, mode: Tool['mode'] = 'effect') {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-effect-'))
  const file = join(dir.path, 'run.sqlite')
  const calls: string[] = []
  let now = 1000
  const sink: Tool = {
    mode,
    version: '1',
    description: 'Synthetic delivery',
    async run(input, ctx) {
      calls.push(ctx.idempotencyKey)
      return input
    },
  }
  const host: Host = {
    world: 'lab',
    roles: { lead: { mission: 'Test delivery', tools: ['deliver'] } },
    tools: { deliver: sink },
    models: {
      default: {
        id: 'script',
        async decide() {
          return { op: 'tool', name: 'deliver', input: 7 }
        },
      },
    },
  }
  const open = () => new Engine(new Store(file, () => now), host)
  let engine = open()
  t.after(() => {
    engine.db.close()
    dir.remove()
  })
  const { id } = engine.start('lead', 'Deliver')
  const [frame] = (await engine.step(id)).frames
  assert(frame.effect)
  const { id: effect, digest } = frame.effect
  function check(...phases: string[]) {
    const { events, missing, unexpected } = engine.learning(id)
    assert.deepEqual(missing, [])
    assert.deepEqual(unexpected, [])
    assert.deepEqual(events.map((event) => event.phase), ['frame', ...phases])
    assert.equal(new Set(events.map((event) => event.key)).size, events.length)
    for (const event of events) {
      assert.equal(event.agent, 'lead')
      assert.equal(event.frame, frame.id)
      if (event.phase !== 'frame') assert.equal(event.effect, effect)
    }
  }
  check()
  if (mode === 'effect') assert.equal(engine.read(id).status, 'approval')
  assert.equal(calls.length, 0)
  return {
    engine,
    id,
    sink,
    calls,
    effect,
    check,
    decide: (allow: boolean) => engine.decideEffect(id, digest, allow),
    expire() {
      now = engine.read(id).lease!.until
    },
    reopen() {
      engine.db.close()
      engine = open()
      return engine
    },
  }
}

test('denial and revocation each close the requested effect without dispatch', async (t) => {
  for (const phase of ['denied', 'revoked']) {
    const { engine, id, decide, check, calls } = await request(t)
    decide(phase === 'revoked')
    if (phase === 'revoked') {
      check() // Approval is administrative.
      engine.host.roles.lead.tools = []
      await engine.step(id)
    }
    assert.throws(() => decide(true))
    check(phase)
    assert.deepEqual(calls, [])
  }
})

test('normal return and pure tool failure each use one result slot', async (t) => {
  const ok = await request(t)
  ok.decide(true)
  await ok.engine.step(ok.id)
  ok.check('result')
  assert.throws(() => ok.engine.reconcile(ok.id, ok.effect, 8))
  assert.deepEqual(ok.calls, [ok.effect])
  const pure = await request(t, 'pure')
  pure.sink.run = async () => {
    throw Error('unavailable')
  }
  assert.equal((await pure.engine.step(pure.id)).status, 'ready')
  pure.check('result')
})

test('lost acknowledgements and responses past the lease require reconciliation even without a poll', async (t) => {
  for (const mode of ['lost', 'late']) {
    const { engine, id, decide, sink, calls, expire, check, effect } = await request(t)
    decide(true)
    const deliver = sink.run
    sink.run = async (input, ctx) => {
      await deliver(input, ctx)
      if (mode === 'lost') throw Error('connection lost')
      return 'stale'
    }
    const dispatch = engine.step(id)
    if (mode === 'late') expire()
    assert.equal((await dispatch).status, 'uncertain')
    assert.equal((await engine.drive(id)).status, 'uncertain')
    check('uncertain')
    assert.throws(() => engine.reconcile(id, 'wrong', 7))
    engine.reconcile(id, effect, 7)
    assert.throws(() => engine.reconcile(id, effect, 8))
    check('uncertain', 'result')
    assert(!JSON.stringify(engine.journal(id)).includes('stale'))
    assert.deepEqual(calls, [effect])
  }
})

test('a delivery resolved synchronously on abort remains uncertain', async (t) => {
  const { engine, id, decide, sink, calls, effect, check } = await request(t)
  const { budget } = decide(true)
  let aborted = false
  sink.run = (_, ctx) => new Promise((resolve) => {
    calls.push(ctx.idempotencyKey)
    ctx.signal.addEventListener('abort', () => {
      aborted = true
      resolve('late delivery')
    })
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dispatch = engine.step(id)
  t.mock.timers.tick(budget.timeoutMs)
  assert.equal((await dispatch).status, 'uncertain')
  assert(aborted)
  assert.equal((await engine.drive(id)).status, 'uncertain')
  check('uncertain')
  assert.deepEqual(calls, [effect])
  assert.doesNotMatch(JSON.stringify(engine.journal(id)), /late delivery/)
})

test('a late return cannot replace a result that another driver has reconciled', async (t) => {
  const { engine, id, decide, sink, calls, expire, effect, check } = await request(t)
  const reply = Promise.withResolvers<string>()
  sink.run = async (_, ctx) => {
    calls.push(ctx.idempotencyKey)
    return reply.promise
  }
  decide(true)
  const dispatch = engine.step(id)
  const next = new Engine(engine.db, engine.host)
  try {
    expire()
    assert.equal((await next.step(id)).status, 'uncertain')
    next.reconcile(id, effect, 'confirmed')
  } finally {
    reply.resolve('stale')
    await assert.rejects(dispatch, /concurrent driver/)
  }
  check('uncertain', 'result')
  assert.deepEqual(calls, [effect])
  const trace = JSON.stringify(next.read(id).frames[0].trace)
  assert.match(trace, /confirmed/)
  assert.doesNotMatch(trace, /stale/)
})

test('failed result commit leaves the dispatch durable and never replays the effect', async (t) => {
  const { engine, id, decide, check, calls, effect, reopen, expire } = await request(t)
  decide(true)
  engine.db.db.exec(`
    CREATE TEMP TRIGGER fail_result AFTER INSERT ON learning_event WHEN NEW.phase = 'result'
    BEGIN SELECT RAISE(ABORT, 'failed result commit'); END;
  `)
  await assert.rejects(engine.step(id), /failed result commit/)
  const next = reopen()
  assert.equal((await next.step(id)).status, 'executing')
  assert.equal(next.journal(id).at(-1).kind, 'dispatched')
  check()
  expire()
  assert.equal((await next.step(id)).status, 'uncertain')
  check('uncertain')
  const recovered = reopen()
  assert.equal((await recovered.drive(id)).status, 'uncertain')
  recovered.reconcile(id, effect, 7)
  reopen()
  check('uncertain', 'result')
  assert.deepEqual(calls, [effect])
})
