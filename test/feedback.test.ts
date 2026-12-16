import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Practice, Store } from '../src/index.ts'
import type { Host } from '../src/index.ts'

const exercise = { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'fixture' }
const input = 'east| moss '
const cfg: Host = {
  world: 'lab', roles: { reader: { mission: 'Format the ticket' }, other: { mission: 'Separate scope' } },
  models: { default: { id: 'original', async decide(c) {
    return { op: 'perform', version: c.skills[0].version, contract: 'ticket' }
  } } },
}
async function mistake(db: Store) {
  const engine = new Engine(db, cfg)
  const school = engine.school('reader')
  const practice = new Practice(school)
  for (const x of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed'])
    practice.review(exercise, x, x.split('|').at(-1)!.toUpperCase())
  const j = await engine.drive(engine.start('reader', exercise.description, input).id)
  assert.equal(j.frames[0].result, ' MOSS ')
  const [event] = engine.learning(j.id).events
  return { id: j.id, event, label: { kind: 'grade' as const, id: 'ticket-1', source: 'independent',
    contract: 'ticket', receipt: event.refs[0], version: school.current('ticket')!.id, expected: 'MOSS' } }
}

test('a delayed correction after model replacement grades once and repairs only after fresh exams', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'feedback-'))
  const path = join(dir.path, 'job.sqlite')
  const db = new Store(path)
  const { id, event, label } = await mistake(db)
  db.close()
  const next = new Store(path)
  try {
    const engine = new Engine(next, { ...cfg, models: {} })
    const school = engine.school('reader')
    const result = engine.feedback('reader', label)
    assert.equal(result.verdict, 'conflict')
    assert.equal(school.current('ticket'), undefined)
    const report = engine.learning(id)
    assert.deepEqual(report.events, [event])
    assert.deepEqual(report.feedback.map(f => f.verdict), ['conflict'])
    assert.deepEqual(report.pending.map(p => p.checker), ['check-selection/1'])
    const before = next.entries(school.who)
    assert.deepEqual(engine.feedback('reader', label), result)
    assert.throws(() => engine.feedback('reader', { ...label, expected: 'incorrect' }), /reuse/)
    assert.deepEqual(next.entries(school.who), before)
    for (const x of ['dock| birch ', 'lake| sand ']) {
      assert.equal(school.current('ticket'), undefined)
      engine.feedback('reader', { ...exercise, kind: 'example', id: x, input: x,
        expected: x.split('|').at(-1)!.trim().toUpperCase() })
    }
    const fixed = school.current('ticket')!
    assert.notEqual(fixed.id, label.version)
    assert.equal(fixed.proof.sealed, 2)
    assert.equal(school.apply('ticket', input).output, 'MOSS')
    assert.equal(school.apply('ticket', 'q| amber ').output, 'AMBER')
    assert.equal(school.cases('ticket').filter(x => x.split === 'regression').length, 1)
  } finally {
    next.close()
  }
})
