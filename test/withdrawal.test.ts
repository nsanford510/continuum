import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store, Mind, School } from '../src/index.ts'
import { blocked, isWithdrawn, withdraw } from '../src/lineage.ts'

const who = { world: 'lab', agent: 'reader' }
const other = { world: 'lab', agent: 'other' }
const marker = { key: 'Quartz', kind: 'fact' as const, text: 'Quartz marker BASIL', source: 'registry', value: 'BASIL' }
const labels = (inputs: string[]) => inputs.map(input => ({ input, expected: input.toUpperCase() }))

test('one withdrawal blocks dependent summaries, skills, receipts and exports across restart', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-withdraw-'))
  const path = join(dir.path, 'store.sqlite')
  let db = new Store(path, () => 200)
  try {
    const m = new Mind(db, who)
    const original = m.observe(marker)
    new Mind(db, other).observe(marker)
    const note = m.note('BASIL summary', 'secondary', [original.id])
    const derived = m.note('BASIL reference', 'reader', [note.id])
    const school = new School(db, who)
    school.teach('caps', 'train', labels(['bay','elm','leaf']), 'training', [derived.id])
    school.teach('caps', 'sealed', labels(['oak','reed']), 'exam')
    const first = school.evaluate('caps', 'Uppercase').skill!
    const receipt = school.apply('caps', 'fern')
    const cap = db.pack(who)
    const imported = { world: 'receiver', agent: 'worker' }
    db.restore(imported, cap, cap.digest)
    assert.equal(new School(db, imported).current('caps')?.id, first.id)
    const change = withdraw(db, who, 'registry')
    assert.equal(change.withdrawn, true)
    assert.deepEqual(change.exports, [cap.digest])
    assert(change.retained.includes('history'))
    assert(change.affected.some(a => a.id === receipt.id && a.kind === 'attempt'))
    assert.equal(withdraw(db, who, 'registry').withdrawn, false)
    assert.throws(() => db.pack(who), /withdrawn/)
    assert.throws(() => m.observe(marker), /withdrawn/)
    assert.throws(() => school.grade(receipt.id, 'FERN', 'oracle'), /receipt/)
    assert.throws(() => school.teach('caps', 'train', labels(['tag']), 'registry'), /withdrawn/)
    assert.equal(school.current('caps'), undefined)
    assert.deepEqual(school.catalog(), [])
    assert.deepEqual(m.recall('BASIL', { notes: true }).hits, [])
    assert.deepEqual(m.recall('BASIL', { notes: true, at: 200 }).hits, [])
    assert.equal(m.resolve('Quartz', 'fact', 200).state, 'unknown')
    assert.equal(db.rows("SELECT 1 FROM recall WHERE owner='lab/reader'").length, 0)
    assert.equal(new Mind(db, other).resolve('Quartz').value, 'BASIL')
    assert.equal(new Mind(db, imported).resolve('Quartz').state, 'unknown')
    assert.equal(new School(db, imported).current('caps'), undefined)
    db.close()
    db = new Store(path, () => 300)
    assert.equal(isWithdrawn(db, who, 'registry'), true)
    assert.equal(blocked(db, who, 'memory', note.id), true)
    assert.equal(new Mind(db, who).resolve('Quartz').state, 'unknown')
    assert.equal(new Mind(db, other).resolve('Quartz').value, 'BASIL')
    assert.throws(() => new School(db, who).apply('caps', 'fern'), /verified skill missing/)
    assert.throws(() => db.restore({ ...who, agent: 'third' }, cap, cap.digest), /withdrawn/)
    // Only independent labels can qualify a new version.
    const replacement = new School(db, who)
    assert.equal(replacement.cases('caps').length, 2)
    replacement.teach('caps', 'train', labels(['bay','elm','leaf']), 'independent')
    replacement.teach('caps', 'sealed', labels(['rain','lake']), 'challenge')
    const fixed = replacement.evaluate('caps', 'Uppercase').skill!
    assert.notEqual(fixed.id, first.id)
    assert.equal(replacement.apply('caps', 'station').output, 'STATION')
    assert.equal(blocked(db, who, 'skill', first.id), true)
    assert.equal(blocked(db, who, 'skill', fixed.id), false)
    new Mind(db, who).observe({ ...marker, source: 'other-registry' })
    assert.equal(new Mind(db, who).resolve('Quartz').value, 'BASIL')
  } finally {
    db.close()
  }
})

test('a receiving scope can refuse an old capsule before restore without affecting another scope', t => {
  const source = new Store(), destination = new Store()
  t.after(() => { source.close(); destination.close() })
  new Mind(source, who).observe(marker)
  const snapshot = source.pack(who)
  const receiving = { ...who, world: 'new' }
  withdraw(destination, receiving, 'registry')
  assert.throws(() => destination.restore(receiving, snapshot, snapshot.digest), /withdrawn/)
  assert.deepEqual(destination.entries(receiving), [])
  assert.deepEqual(new Mind(destination, receiving).all(), [])
  destination.restore(other, snapshot, snapshot.digest)
  assert.equal(new Mind(destination, other).resolve('Quartz').state, 'known')
})

test('a proposal retains its own observation roots and a failed withdrawal leaves the graph intact', t => {
  const db = new Store()
  t.after(() => db.close())
  const school = new School(db, who), mind = new Mind(db, who)
  const memory = mind.observe(marker)
  const p = school.propose('caps', [['upper']], 'proposer', [memory.id])
  school.teach('caps', 'train', labels(['bay', 'elm', 'leaf']), 'training')
  school.teach('caps', 'sealed', labels(['oak', 'reed']), 'exam')
  const skill = school.evaluate('caps', 'Uppercase', p.id).skill!
  assert.throws(() => db.transaction(() => {
    withdraw(db, who, 'registry')
    throw Error('interrupt')
  }), /interrupt/)
  assert.equal(school.current('caps')?.id, skill.id)
  assert.equal(mind.resolve('Quartz').value, 'BASIL')
  withdraw(db, who, 'registry')
  assert.equal(school.current('caps'), undefined)
  assert.equal(db.get(who, 'proposal', p.id), undefined)
  assert.equal(school.cases('caps').length, 5)
})
