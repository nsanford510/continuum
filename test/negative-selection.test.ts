import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Engine, Store, options, Practice, withdraw } from '../src/index.ts'
import type { Context, Host } from '../src/index.ts'

const goal = 'What is the population of Quartz?'
const host = (id: string): Host => ({
  world: 'lab', roles: { reader: { mission: 'Choose a record' } },
  models: { default: { id, async decide(c: Context) {
    return options(c)[0]?.action ?? { op: 'abstain', reason: 'No record applies.' }
  } } },
})
const run = (engine: Engine, q: string) => engine.drive(engine.start('reader', q).id)

test('a negative selection verdict changes the successor’s choice without destroying the fact', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'selection-'))
  const path = join(dir.path, 'store.sqlite')
  let db = new Store(path)
  try {
    const read = (name: string) => JSON.parse(readFileSync(new URL('../evidence/' + name + '.json', import.meta.url), 'utf8'))
    const first = new Engine(db, host('author'))
    const scope = first.scope('reader')
    db.restore(scope, read('agent'), read('trial').digest)
    const wrong = await run(first, goal)
    assert.equal(wrong.frames[0].result, 'BASIL')
    const [event] = first.learning(wrong.id).events
    const verdict = first.feedback('reader', { kind: 'selection', source: 'referee', id: 'bad-property',
      event: event.key, version: event.refs[0], appropriate: false })
    assert.equal(verdict.verdict, 'conflict')
    db.close()
    db = new Store(path)
    const next = new Engine(db, host('successor'))
    assert.equal((await run(next, goal)).status, 'abstained')
    assert.equal((await run(next, 'How many residents live in Quartz?')).status, 'abstained')
    assert.equal((await run(next, 'What is the registry marker for Quartz?')).frames[0].result, 'BASIL')
    assert.equal(next.mind('reader').resolve('Quartz').value, 'BASIL')
    withdraw(db, scope, 'referee')
    assert.equal((await run(next, goal)).frames[0].result, 'BASIL')
    assert.equal((await run(next, 'How many residents live in Quartz?')).frames[0].result, 'BASIL')
  } finally {
    db.close()
  }
})

test('a selection correction prevents a repeat by either action while preserving the correct method', async t => {
  const db = new Store()
  t.after(() => db.close())
  const h = host('author')
  const engine = new Engine(db, h)
  const task = { contract: 'caps', description: 'Uppercase text', source: 'labels' }
  const school = engine.school('reader')
  for (const s of ['x','y','z','a','b']) new Practice(school).review(task, s, s.toUpperCase())
  const version = school.current('caps')!.id
  const request = () => engine.drive(engine.start('reader', 'lowercase', 'Mix', { calls: 1 }).id)
  h.models.default.decide = async () => ({ op: 'perform', contract: 'caps', version })
  const wrong = await request()
  const event = engine.learning(wrong.id).events[0]
  engine.feedback('reader', { kind: 'selection', source: 'judge', id: 'negative',
    version, event: event.key, appropriate: false })
  assert.equal(engine.learning(wrong.id).pending.length, 1)
  assert.equal(engine.learning((await request()).id).events[0].outcome, 'rejected')
  h.models.default.decide = async () => ({ op: 'apply', contract: 'caps', input: 'Mix' })
  assert.equal(engine.learning((await request()).id).events[0].outcome, 'rejected')
  assert.equal(school.current('caps')!.id, version)
  assert.equal(school.apply('caps','Mix').output, 'MIX')
})
