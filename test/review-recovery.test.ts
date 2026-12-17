import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Store, withdraw } from '../src/index.ts'
import type { Fixture, Host } from '../src/index.ts'

const agent = 'reader'
const host = (): Host => ({ world: 'lab', models: {}, roles: { reader: { mission: 'Capitalize' } } })
function prepare(db: Store) {
  const e = new Engine(db, host())
  for (const input of ['a','b','c','d','e'])
    e.feedback(agent, { id: input, kind: 'example', contract: 'upper', source: 'training',
      description: 'Capitalize', input, expected: input.toUpperCase() })
  const version = e.school(agent).current('upper')!.id
  e.direct(agent, 'query', { op: 'apply', contract: 'upper', input: 'fox', version })
  return e.scope(agent)
}
function reviewer(db: Store, check: Fixture['check']) {
  return new Engine(db, { ...host(), fixtures: { reader: { upper: { source: 'oracle', version: '1', check } } } })
}
const state = (db: Store) => db.rows("SELECT state,attempts FROM review_job WHERE checker='grade-receipt/1'")[0]

test('the lease survives a checker interruption and ignores the old result after a new verdict', () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'lease-'))
  let time = 10
  const path = join(temp.path, 'work.sqlite')
  const a = new Store(path, () => time)
  const b = new Store(path, () => time)
  try {
    prepare(a)
    let second = 0
    const check = () => { second++; return { id: 'good', expected: 'FOX' } }
    const e = reviewer(a, () => {
      assert.equal(a.db.isTransaction, false)
      reviewer(b, check)
      assert.equal(second, 0)
      time += 31_000
      reviewer(b, check)
      return { id: 'stale', expected: 'wrong' }
    })
    assert.equal(second, 1)
    assert(e.school(agent).current('upper'))
    assert.equal(state(a).attempts, 2)
    assert.equal(a.rows('SELECT * FROM review_result').length, 1)
    assert.equal(a.rows("SELECT * FROM feedback_event WHERE source='oracle'")[0].externalId, 'good')
  } finally { a.close(); b.close() }
})

test('transient failures stop at three attempts, even after reopening the engine', t => {
  let time = 1
  const db = new Store(':memory:', () => time)
  t.after(() => db.close())
  prepare(db)
  let calls = 0
  const e = reviewer(db, () => { calls++; throw Error('transient') })
  e.review(agent)
  assert.equal(calls, 1)
  for (let i = 0; i < 5; i++) { time += 10_000; e.review(agent) }
  assert.equal(calls, 3)
  reviewer(db, () => { calls++; throw Error('no further calls expected') })
  assert.equal(calls, 3)
  assert.equal(state(db).state, 'unresolved')
  assert.equal(db.rows('SELECT * FROM review_result').length, 0)
})

for (const mode of ['training','oracle','expiry','policy']) {
  test('a pending grade cannot outlive ' + mode, t => {
    let time = 1
    const db = new Store(':memory:', () => time)
    t.after(() => db.close())
    const scope = prepare(db)
    let calls = 0
    const h = host()
    h.fixtures = { reader: { upper: { source: 'oracle', version: '1', check() {
      calls++
      if (mode === 'expiry') time += 8 * 86400000
      else withdraw(db, scope, mode)
      return { id: 'obsolete', expected: 'wrong' }
    } } } }
    if (mode === 'policy') h.learning = { version: 'v2', retain: () => true }
    const e = new Engine(db, h)
    e.review(agent)
    assert.equal(calls, mode === 'policy' ? 0 : 1)
    assert.equal(db.rows('SELECT * FROM review_result').length, 0)
    assert.equal(state(db).state, mode === 'expiry' ? 'expired' : 'cancelled')
  })
}
