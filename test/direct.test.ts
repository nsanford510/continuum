import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Engine, Practice, Store, canonical } from '../src/index.ts'
import type { LearningPolicy } from '../src/index.ts'

function reader(db: Store, world = 'lab', learning?: LearningPolicy) {
  return new Engine(db, {
    world, learning, models: {},
    roles: { reader: { mission: 'Read' }, peer: { mission: 'Check' } },
  })
}

function ticket(engine: Engine) {
  const school = engine.school('reader')
  const practice = new Practice(school)
  const ex = { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'fixture' }
  for (const input of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed'])
    practice.review(ex, input, input.split('|').at(-1)!.toUpperCase())
  return {
    op: 'apply' as const, contract: ex.contract, version: school.current(ex.contract)!.id,
    input: 'east| moss ',
  }
}

test('a direct call without a model commits one receipt, decision and set of checks across restart', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-direct-'))
  const file = join(dir.path, 'run.sqlite')
  let db = new Store(file)
  try {
    const first = reader(db)
    const request = ticket(first)
    const served = first.direct('reader', 'operation-1', request)
    assert('output' in served.result)
    assert.equal(served.result.output, ' MOSS ')
    assert.equal(served.result.skill, request.version)
    const events = db.rows("SELECT key, refs FROM learning_event WHERE phase='direct'")
    assert.deepEqual(events.map(e => e.key), [served.key])
    assert.equal(JSON.parse(events[0].refs)[0], served.result.id)
    const jobs = db.rows('SELECT * FROM review_job')
    assert(jobs.some(j => j.event === served.key && j.checker === 'grade-receipt/1' && j.target === request.version))
    db.close()
    db = new Store(file)
    const next = reader(db)
    assert.deepEqual(next.direct('reader', 'operation-1', request), served)
    assert.throws(() => next.direct('reader', 'operation-1', { ...request, input: 'other' }), /conflict/)
    assert.equal(db.list(next.scope('reader'), 'attempt').length, 1)
    assert.equal(db.rows("SELECT * FROM learning_event WHERE phase='direct'").length, 1)
    assert.deepEqual(db.rows('SELECT * FROM review_job'), jobs)
    assert.doesNotMatch(canonical(db.rows('SELECT * FROM direct_operation')), /moss/i)
    next.school('reader').grade(served.result.id, 'MOSS', 'fixture')
    assert.throws(() => next.direct('reader', 'operation-1', request), /unavailable/)
  } finally {
    db.close()
  }
})

test('exact lookup revalidates scoped evidence and never reissues a stale response', t => {
  let now = 100
  const db = new Store(':memory:', () => now)
  t.after(() => db.close())
  const e = reader(db), mind = e.mind('reader')
  const request = { op: 'resolve' as const, key: 'Quartz' }
  const fact = { kind: 'fact' as const, key: 'Quartz', text: 'Marker', value: 'BASIL', source: 'registry' }
  const first = mind.observe(fact)
  const known = e.direct('reader', 'query', request)
  assert.deepEqual(known.result, mind.resolve('Quartz'))
  assert.deepEqual(e.direct('reader', 'query', request), known)
  assert.deepEqual(JSON.parse(db.rows('SELECT refs FROM learning_event WHERE key=?', known.key)[0].refs), [first.id])
  const other = reader(db, 'other')
  for (const missing of [e.direct('peer', 'query', request), other.direct('reader', 'query', request)]) {
    assert.deepEqual(missing.result, { state: 'unknown', evidence: [] })
    assert.notEqual(missing.key, known.key)
  }
  other.mind('reader').observe(fact)
  assert.throws(() => other.direct('reader', 'query', request), /stale/)
  const second = mind.observe({ ...fact, value: 'MINT' }, true)
  assert.throws(() => e.direct('reader', 'query', request), /stale/)
  const revised = e.direct('reader', 'query-2', request)
  assert.deepEqual(revised.result, mind.resolve('Quartz'))
  mind.retire(second.id)
  assert.throws(() => e.direct('reader', 'query-2', request), /stale/)
  mind.observe({ ...fact, expires: now + 10 })
  e.direct('reader', 'query-3', request)
  now += 10
  assert.throws(() => e.direct('reader', 'query-3', request), /stale/)
  assert.equal(db.rows('SELECT * FROM direct_operation').length, 5)
  assert.doesNotMatch(canonical(db.rows('SELECT * FROM direct_operation')), /Quartz|BASIL|MINT/)
})

test('direct service checks retention before serving or replaying and rolls back failed commits', t => {
  const db = new Store()
  t.after(() => db.close())
  const e = reader(db)
  const request = ticket(e)
  for (const retain of [() => false, () => { throw Error('invalid filter') }])
    assert.throws(() => reader(db, 'lab', { version: 'test/1', retain }).direct('reader', 'job', request), /retention/)
  assert.throws(() => e.direct('reader', '', request))
  assert.throws(() => e.direct('reader', 'job', { ...request, version: '' }))
  assert.throws(() => e.direct('reader', 'job', { ...request, version: 'unknown' }))
  assert.throws(() => e.direct('reader', 'job', { ...request, input: [2] }), /shape/)
  db.db.exec(`
    CREATE TEMP TRIGGER direct_fault BEFORE INSERT ON direct_operation
    BEGIN SELECT RAISE(ABORT, 'direct fault'); END;
  `)
  assert.throws(() => e.direct('reader', 'job', request), /direct fault/)
  assert.deepEqual(db.list(e.scope('reader'), 'attempt'), [])
  for (const table of ['direct_operation', 'learning_event', 'candidate', 'review_job'])
    assert.deepEqual(db.rows('SELECT * FROM ' + table), [])
  db.db.exec('DROP TRIGGER direct_fault')
  const scoped = reader(db, 'lab', { version: 'test/1', retain: event => event.phase === 'direct' })
  const served = scoped.direct('reader', 'job', request)
  assert.throws(() => e.direct('reader', 'job', request), /policy/)
  scoped.host.learning!.retain = () => false
  assert.throws(() => scoped.direct('reader', 'job', request), /retention/)
  assert.equal(db.rows('SELECT event FROM direct_operation')[0].event, served.key)
})
