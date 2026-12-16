import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Practice, Store } from '../src/index.ts'
import type { Action, Model } from '../src/index.ts'

function fixture(decide: Model['decide']) {
  return new Engine(new Store(':memory:', () => 100), {
    world: 'lab',
    models: { default: { id: 'script', decide } },
    roles: { reader: { mission: 'Read the registry', tools: ['echo'], team: ['critic'] },
      critic: { mission: 'Check the request' } },
    tools: { echo: { version: '1', description: 'Echo', mode: 'pure', async run(x) { return x } } },
  })
}

test('a rejection and two provider failures commit three separate frame decisions', async () => {
  let calls = 0
  const engine = fixture(async () => {
    if (++calls === 1) return { op: 'notAnAction' }
    throw Error('offline')
  })
  const job = await engine.drive(engine.start('reader', 'Read Quartz').id)
  assert.equal(job.status, 'abstained')
  assert.equal(calls, 3)
  const expected = engine.journal(job.id).filter(x => x.kind === 'checkpoint').map(x => x.rev)
  assert.equal(expected.length, 3)
  const db = engine.db
  const actual = db.rows("SELECT 1 FROM sqlite_master WHERE name='learning_event'").length
    ? db.rows("SELECT rev FROM learning_event WHERE run=? AND phase='frame' ORDER BY rev", job.id)
    : []
  assert.deepEqual(actual.map(x => x.rev), expected)
  const report = engine.learning(job.id)
  assert.deepEqual(report.events.map(x => x.outcome), ['rejected', 'providerFailure', 'providerFailure'])
  assert.deepEqual(report.events.map(x => x.disposition), ['candidate', 'candidate', 'repeat'])
  assert.deepEqual(report.missing, [])
  assert.deepEqual(report.unexpected, [])
  db.close()
})

test('each action has a decision from its executed branch, independent of tool observations and joins', async () => {
  const queue: Action[] = []
  let calls = 0
  const engine = fixture(async () => {
    calls++
    return queue.shift()
  })
  const fact = engine.mind('reader').observe({
    key: 'Quartz', kind: 'fact', source: 'registry', text: 'Quartz marker', value: 'BASIL',
  })
  const school = engine.school('reader')
  const practice = new Practice(school)
  for (const input of ['bay', 'west', 'elm', 'east', 'pool'])
    practice.review({ contract: 'caps', description: 'Make uppercase', source: 'fixture' }, input, input.toUpperCase())
  const version = school.current('caps')!.id
  const cases = {
    resolve: { key: 'Quartz' },
    recall: { query: 'Quartz' },
    cite: { memory: fact.id },
    answer: { value: 'a tentative result' },
    abstain: { reason: 'unknown' },
    note: { text: 'a provisional idea' },
    apply: { contract: 'caps', input: 'amber' },
    perform: { contract: 'caps', version },
    propose: { contract: 'caps', program: [['upper']] },
    compute: { program: [['upper']], input: 'amber' },
    delegate: { tasks: [{ agent: 'critic', goal: 'Review', input: null }] },
    tool: { name: 'echo', input: 'amber' },
  } satisfies { [K in Action['op']]: Omit<Extract<Action, { op: K }>, 'op'> }
  for (const [op, fields] of Object.entries(cases)) {
    queue.push({ op, ...fields } as Action)
    const job = await engine.step(engine.start('reader', 'Read Quartz', 'amber').id)
    const report = engine.learning(job.id)
    assert.deepEqual(report.events.map(x => [x.phase, x.outcome]), [['frame', op]])
    assert.deepEqual(report.missing, [])
    assert.deepEqual(report.unexpected, [])
    if (['resolve', 'recall', 'compute', 'abstain', 'delegate', 'tool'].includes(op))
      assert.equal(report.events[0].disposition, 'none')
    if (['perform', 'apply', 'propose', 'cite', 'answer'].includes(op))
      assert.equal(report.events[0].refs.length > 0, true)
  }
  assert.equal(calls, Object.keys(cases).length)
  assert.deepEqual(engine.mind('reader').all().filter(x => x.kind === 'note').map(x => x.text), ['a provisional idea'])
  engine.db.close()
})

test('malformed and oversized replies cannot impersonate provider failures or strand the reservation', async t => {
  let deep: unknown = 'nested'
  for (let i = 0; i < 44; i++) deep = [deep]
  const replies = [
    { op: 'providerFailure' }, { op: 'answer', value: deep },
    { op: 'propose', contract: 'bad', program: [['unknown']] },
    { op: 'abstain', reason: 'unknown', privateMetadata: 'never journal this' },
  ]
  const e = fixture(async () => replies.shift())
  t.after(() => e.db.close())
  const j = await e.drive(e.start('reader', 'test').id)
  assert.equal(j.status, 'abstained')
  assert.deepEqual(e.learning(j.id).events.map(x => x.outcome), ['rejected', 'providerFailure', 'rejected', 'abstain'])
  assert.deepEqual(e.db.list(e.scope('reader'), 'proposal'), [])
  assert.deepEqual(e.learning(j.id).pending, [])
  assert.doesNotMatch(JSON.stringify(e.journal(j.id)), /never journal this/)
})

test('a separate host can inspect a committed run through NDJSON with no provider', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-report-'))
  const file = join(dir.path, 'run.sqlite')
  const db = new Store(file)
  let id: string
  try {
    const engine = new Engine(db, {
      world: 'lab', roles: { reader: { mission: 'Read' } },
      models: { default: { id: 'script', async decide() { return { op: 'answer', value: 'BASIL' } } } },
    })
    id = (await engine.drive(engine.start('reader', 'Quartz marker').id)).id
  } finally {
    db.close()
  }
  const child = spawnSync(process.execPath,
    ['src/cli.ts', '--db', file, '--world', 'lab', '--agent', 'reader'], {
      cwd: new URL('../', import.meta.url), encoding: 'utf8', windowsHide: true,
      input: JSON.stringify({ op: 'learning', run: id }), timeout: 10000,
    })
  assert.equal(child.status, 0, child.stderr)
  const { ok, result } = JSON.parse(child.stdout)
  assert(ok)
  assert.equal(result.schema, 'learning-report/1')
  assert.equal(result.events.length, 1)
  assert.equal(result.pending[0].event, result.events[0].key)
  assert.deepEqual([result.missing, result.unexpected], [[], []])
  assert.doesNotMatch(child.stdout, /BASIL/)
})
