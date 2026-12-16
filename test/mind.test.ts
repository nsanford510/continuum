import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mind, Store, canonical, size, verifyCapsule, sha } from '../src/index.ts'
const who = { world: 'lab', agent: 'reader' }
const fact = {
  key: 'North',
  kind: 'fact' as const,
  text: 'Station North uses marker RED',
  value: 'RED',
  source: 'trusted.reader',
}

test('unrelated facts do not intrude into automatic context, but remain discoverable', () => {
  const db = new Store(),
    m = new Mind(db, who)
  const a = m.observe({ ...fact, aliases: ['polar base'] })
  assert.equal(m.recall('What is the station marker for East?', { automatic: true }).hits.length, 0)
  assert.equal(m.recall('What is the station marker for East?').hits[0].id, a.id)
  assert.equal(m.recall('polar base', { automatic: true }).hits[0].id, a.id)
  assert.equal(m.recall('Station North', { automatic: true }).hits[0].id, a.id)
  assert.equal(new Mind(db, { ...who, world: 'private' }).resolve('North').state, 'unknown')
  assert.equal(new Mind(db, { ...who, agent: 'other' }).recall('North').hits.length, 0)
  assert.equal(m.observe({ ...fact, aliases: ['polar base'] }).id, a.id)
  db.close()
})
test('correction is temporal and invalidates derived records transitively', () => {
  let at = 100
  const db = new Store(':memory:', () => at),
    m = new Mind(db, who)
  const a = m.observe(fact)
  const b = m.observe({ ...fact, key: 'map', depends: [a.id] })
  m.observe({ ...fact, key: 'science', depends: [b.id] })
  at = 200
  m.observe({ ...fact, text: 'North is now BLUE', value: 'BLUE', source: 'new' })
  assert.equal(m.resolve('North').state, 'disputed')
  assert.deepEqual(m.recall('North').conflicts, ['North'])
  assert.equal(m.resolve('science').state, 'unknown')
  at = 300
  m.observe({ ...fact, text: 'North uses BLUE', value: 'BLUE', source: 'resolution' }, true)
  assert.equal(m.resolve('North').value, 'BLUE')
  assert.equal(m.resolve('North', 'fact', 150).value, 'RED')
  assert.equal(m.resolve('North', 'fact', 250).state, 'disputed')
  assert.equal(m.resolve('science', 'fact', 150).value, 'RED')
  assert.equal(m.resolve('science').state, 'unknown')
  db.close()
})
test('typed values conflict even when descriptions match', () => {
  const m = new Mind(new Store(), who)
  m.observe({ ...fact, value: 0 })
  m.observe({ ...fact, value: false })
  assert.equal(m.resolve(fact.key).state, 'disputed')
})
test('entity qualification restricts automatic citations and travels across a model change', () => {
  const db = new Store(),
    m = new Mind(db, who)
  const a = m.observe(fact),
    before = m.resolve('North')
  m.qualify(a.id, ['marker', 'registry record'], 'host')
  const cap = db.pack(who),
    target = new Store()
  target.restore(who, cap, cap.digest)
  const copy = new Mind(target, who)
  assert.deepEqual(before, copy.resolve('North'))
  assert.equal(copy.recall('Population of North?', { automatic: true }).hits.length, 0)
  assert.equal(copy.recall('North registry record', { automatic: true }).hits[0].id, a.id)
  assert.equal(copy.recall('North marker', { automatic: true }).hits[0].id, a.id)
})
test('a hypothesis stays provisional and is retired after expiration', () => {
  let at = 20
  const db = new Store(':memory:', () => at),
    m = new Mind(db, who)
  const n = m.note('North is red', 'model')
  assert(!m.recall('North').hits.length)
  assert.equal(m.recall('North', { notes: true }).hits[0].provisional, true)
  assert.equal(m.resolve(n.key).state, 'unknown')
  at += 8 * 86400000
  assert.equal(m.recall('North', { notes: true }).hits.length, 0)
  assert.equal(m.consolidate().retired, 1)
  assert.equal(m.recall('North', { notes: true, at: 22 }).hits.length, 1)
})
test('ranking honors negative feedback and respects utf8 budgets', () => {
  const m = new Mind(new Store(), who)
  const row = m.observe({ ...fact, text: 'North is 🪐' })
  const before = m.recall('North').hits[0].score
  m.rate(row.id, false)
  assert(m.recall('North').hits[0].score < before)
  for (let i = 32; i <= 512; i += 9) {
    const { hits, conflicts, bytes } = m.recall('North', { maxBytes: i })
    assert.equal(size(canonical({ hits, conflicts })), bytes)
    assert(bytes <= i)
  }
})
test('embeddings cannot cross incompatible embedding spaces', () => {
  const m = new Mind(new Store(), who)
  m.observe({ ...fact, vector: { space: 'one', values: [0, 1] } })
  assert.equal(m.recall('unrelated', { vector: { space: 'one', values: [0, 1] } }).hits.length, 1)
  assert.equal(m.recall('unrelated', { vector: { space: 'two', values: [0, 1] } }).hits.length, 0)
})
test('capsule round trip is isolated, anchored and non-destructive', () => {
  const db = new Store(),
    m = new Mind(db, who)
  m.observe(fact)
  const src = db.pack(who),
    dest = { world: 'two', agent: 'receiver' }
  assert.throws(() => db.restore(dest, src, 'wrong'))
  db.restore(dest, src, src.digest)
  assert.throws(() => db.restore(dest, src, src.digest))
  assert.equal(new Mind(db, dest).resolve('North').value, 'RED')
  verifyCapsule(db.pack(dest))
  src.entries[0].at = 1
  const { format, source, entries } = src
  src.digest = sha(canonical({ format, source, entries }))
  assert.throws(() => verifyCapsule(src), /broken history/)
})
test('aborted transactions cannot leave an indexed ghost', () => {
  const db = new Store(),
    m = new Mind(db, who)
  assert.throws(() =>
    db.transaction(() => {
      m.observe(fact)
      throw Error('interrupt')
    }),
  )
  assert.equal(m.recall('North').hits.length, 0)
  assert.equal(db.entries(who).length, 0)
})
