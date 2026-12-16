import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Engine, Store } from '../src/index.ts'
import type { Host } from '../src/index.ts'

for (const stop of ['cancel', 'deadline', 'lease', 'reclaimed']) {
  test(`discarded reply after ${stop} creates no note, decision or review`, async (t) => {
    const dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-reply-'))
    const file = join(dir.path, 'run.sqlite')
    const reply = Promise.withResolvers<unknown>()
    let now = 1000
    let calls = 0
    const host: Host = {
      world: 'lab',
      roles: { lead: { mission: 'Read station record' } },
      models: {
        default: {
          id: 'script',
          async decide() {
            return ++calls === 1 ? reply.promise : { op: 'answer', value: 'BASIL' }
          },
        },
      },
    }
    const open = () => new Engine(new Store(file, () => now), host)
    const original = open()
    const other = open()
    t.after(() => {
      original.db.close()
      other.db.close()
      dir.remove()
    })
    const limits = stop === 'deadline' ? { deadlineMs: 10000 } : {}
    const { id, expires } = original.start('lead', 'Read the marker for Quartz', null, limits)
    const pending = original.step(id)
    const busy = await other.drive(id)
    assert.equal(busy.status, 'thinking')
    assert.equal((await other.step(id)).rev, busy.rev)
    assert.equal(calls, 1)
    if (stop === 'cancel') other.cancel(id)
    else if (stop === 'deadline') {
      assert(expires < busy.lease!.until)
      now = expires
    } else {
      now = busy.lease!.until
      if (stop === 'reclaimed') assert.equal((await other.step(id)).status, 'ready')
    }
    reply.resolve({ op: 'note', text: 'discarded reply' })
    await pending
    const { events, pending: reviews, missing, unexpected } = other.learning(id)
    assert.deepEqual([events, reviews, missing, unexpected], [[], [], [], []])
    assert.deepEqual(other.mind('lead').all(), [])
    assert(!JSON.stringify(other.journal(id)).includes('discarded reply'))
    const done = await other.drive(id)
    if (stop === 'cancel' || stop === 'deadline') {
      assert.equal(done.status, 'stopped')
      assert.equal(calls, 1)
      assert.deepEqual(other.learning(id).events, [])
    } else {
      assert.equal(done.frames[0].result, 'BASIL')
      assert.equal(done.spent, 2)
      assert.equal(calls, 2)
      const accepted = other.learning(id).events
      assert.equal(accepted.length, 1)
      assert.equal(accepted[0].rev, done.rev)
    }
  })
}

test('a note resolved synchronously on abort loses to the provider timeout', async (t) => {
  const db = new Store(':memory:', () => 1000)
  t.after(() => db.close())
  let aborted = false
  const engine = new Engine(db, {
    world: 'lab',
    roles: { lead: { mission: 'Read station record' } },
    models: {
      default: {
        id: 'script',
        decide(_, signal) {
          return new Promise((resolve) => {
            signal.addEventListener('abort', () => {
              aborted = true
              resolve({ op: 'note', text: 'late marker' })
            })
          })
        },
      },
    },
  })
  const { id, budget } = engine.start('lead', 'Read the marker')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const step = engine.step(id)
  t.mock.timers.tick(budget.timeoutMs)
  await step
  assert(aborted)
  assert.deepEqual(engine.learning(id).events.map((e) => e.outcome), ['providerFailure'])
  assert.deepEqual(engine.mind('lead').all(), [])
  assert.doesNotMatch(JSON.stringify(engine.journal(id)), /late marker/)
})

test('abrupt process exits after reservation and dispatch recover differently', async (t) => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-crash-'))
  const file = join(dir.path, 'run.sqlite')
  const sink = join(dir.path, 'deliveries')
  let now = 1000
  const host: Host = {
    world: 'lab',
    roles: { lead: { mission: 'Deliver', tools: ['deliver'] } },
    models: {
      default: {
        id: 'receiver',
        async decide(ctx) {
          return ctx.observations.length
            ? { op: 'answer', value: 'done' }
            : { op: 'tool', name: 'deliver', input: 7 }
        },
      },
    },
    tools: {
      deliver: {
        mode: 'effect',
        version: '1',
        description: 'Test sink',
        async run(input, ctx) {
          appendFileSync(sink, ctx.idempotencyKey)
          return input
        },
      },
    },
  }
  const db = new Store(file, () => now)
  t.after(() => {
    db.close()
    dir.remove()
  })
  const engine = new Engine(db, host)
  const { id } = engine.start('lead', 'Deliver')
  // No return, exception handling or clean SQLite shutdown in the child.
  function crash(exitCode: number) {
    const script = `
      import { Engine, Store } from './src/index.ts'
      import { appendFileSync } from 'node:fs'
      const [file, id, sink, now, config] = process.argv.slice(1)
      const host = JSON.parse(config)
      host.models.default.decide = () => process.exit(41)
      host.tools.deliver.run = (_, ctx) => {
        appendFileSync(sink, ctx.idempotencyKey)
        process.exit(42)
      }
      await new Engine(new Store(file, () => Number(now)), host).step(id)
    `
    const child = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', script, file, id, sink, String(now), JSON.stringify(host)],
      { cwd: new URL('../', import.meta.url), windowsHide: true, encoding: 'utf8', timeout: 10000 },
    )
    assert.equal(child.status, exitCode, child.stderr)
    now = engine.read(id).lease!.until
  }
  crash(41)
  assert.equal((await engine.step(id)).status, 'ready')
  assert.deepEqual(engine.learning(id).events, [])
  assert.equal((await engine.drive(id)).status, 'approval')
  const ticket = engine.pending(id)[0]
  engine.decideEffect(id, ticket.digest!, true)
  crash(42)
  assert.equal((await engine.drive(id)).status, 'uncertain')
  engine.reconcile(id, ticket.id!, 7)
  assert.equal((await engine.drive(id)).status, 'done')
  const { events, missing, unexpected } = engine.learning(id)
  assert.deepEqual(events.map((event) => event.phase), ['frame', 'uncertain', 'result', 'frame'])
  assert.deepEqual([missing, unexpected], [[], []])
  assert.equal(readFileSync(sink, 'utf8'), ticket.id)
})
