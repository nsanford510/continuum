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

test('a stale label follows the old receipt and only suspends a replacement that fails the same valid case', () => {
  const db = new Store()
  try {
    const engine = new Engine(db, { ...cfg, models: {} })
    const school = engine.school('reader')
    school.teach('ticket', 'train', ['bay|fern', 'west|pine', 'pond|elm|leaf'].map(x => ({
      input: x, expected: x.split('|').at(-1)!.toUpperCase(),
    })), 'fixture')
    school.teach('ticket', 'sealed', ['east|oak', 'pool|reed'].map(x => ({
      input: x, expected: x.split('|').at(-1)!.toUpperCase(),
    })), 'fixture')
    const p1 = school.propose('ticket', [['replace', '\t', ''], ['split', '|'], ['at', -1], ['upper']], 'v1')
    const v1 = school.evaluate('ticket', 'uppercase last', p1.id).skill!
    const oldReceipt = school.apply('ticket', input, v1.id)
    assert.equal(oldReceipt.output, ' MOSS ')

    // Case 1: replacement independently fails the same valid case -> suspended.
    school.teach('ticket', 'sealed', ['dock|birch', 'lake|sand'].map(x => ({
      input: x, expected: x.split('|').at(-1)!.toUpperCase(),
    })), 'fixture-2')
    const p2 = school.propose('ticket', [['upper'], ['split', '|'], ['at', -1]], 'v2-buggy')
    const v2 = school.evaluate('ticket', 'uppercase last', p2.id).skill!
    assert.notEqual(v2.id, v1.id)
    const staleFail = engine.feedback('reader', {
      kind: 'grade', id: 'late-1', source: 'oracle', contract: 'ticket',
      version: v1.id, receipt: oldReceipt.id, expected: 'MOSS',
    })
    assert.equal(staleFail.verdict, 'conflict')
    assert.equal(staleFail.stale, true)
    assert.equal(staleFail.settled, null)
    assert.equal(school.current('ticket'), undefined)

    // Case 2: a passing replacement is NOT suspended by a late grade on an older broken version.
    const db2 = new Store()
    try {
      const e2 = new Engine(db2, { ...cfg, models: {} })
      const s2 = e2.school('reader')
      s2.teach('other', 'train', ['bay|fern', 'west|pine', 'pond|elm|leaf'].map(x => ({
        input: x, expected: x.split('|').at(-1)!.toUpperCase(),
      })), 'fixture')
      s2.teach('other', 'sealed', ['east|oak', 'pool|reed'].map(x => ({
        input: x, expected: x.split('|').at(-1)!.toUpperCase(),
      })), 'fixture')
      const a1 = s2.evaluate('other', 'trim last', s2.propose('other', [['replace', '\t', ''], ['split', '|'], ['at', -1], ['upper']], 'a1').id).skill!
      const badReceipt = s2.apply('other', input, a1.id)
      s2.teach('other', 'sealed', ['dock|birch', 'lake|sand'].map(x => ({
        input: x, expected: x.split('|').at(-1)!.toUpperCase(),
      })), 'fixture-2')
      const a2 = s2.evaluate('other', 'trim last', s2.propose('other', [['split', '|'], ['at', -1], ['trim'], ['upper']], 'a2').id).skill!
      const late = e2.feedback('reader', {
        kind: 'grade', id: 'late-2', source: 'oracle', contract: 'other',
        version: a1.id, receipt: badReceipt.id, expected: 'MOSS',
      })
      assert.equal(late.verdict, 'conflict')
      assert.equal(late.stale, true)
      assert.equal(late.settled, a2.id)
      assert.equal(s2.current('other')?.id, a2.id)
    } finally {
      db2.close()
    }
  } finally {
    db.close()
  }
})

test('disagreement stays open without trusted labels and Practice consumes validated receipts without grading twice', async () => {
  const db = new Store()
  try {
    const engine = new Engine(db, cfg)
    const school = engine.school('reader')
    const practice = new Practice(school)
    for (const x of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed'])
      practice.review(exercise, x, x.split('|').at(-1)!.toUpperCase())
    const live = school.current('ticket')!
    const run = await engine.drive(engine.start('reader', exercise.description, input).id)
    const receiptId = engine.learning(run.id).events[0].refs[0]
    assert.equal(school.current('ticket')?.id, live.id)
    assert.equal(engine.learning(run.id).pending.some(p => p.checker === 'grade-receipt/1'), true)

    // Feedback grades once; Practice consumes that graded receipt without calling grade twice.
    engine.feedback('reader', {
      kind: 'grade', id: 'g-1', source: 'oracle', contract: 'ticket',
      version: live.id, receipt: receiptId, expected: 'MOSS',
    })
    assert.throws(() => practice.review(exercise, input, 'WRONG', receiptId), /contradictory/)
    const outcome = practice.review(exercise, input, 'MOSS', receiptId)
    assert.equal(outcome.active, null)
    assert.equal(outcome.phase, 'collecting')

    // One fresh label is insufficient; slot remains empty when synthesis cannot fit fresh labels.
    engine.feedback('reader', {
      kind: 'example', id: 'ex-1', source: 'oracle', contract: 'impossible',
      description: 'Arbitrary mapping', input: 'a', expected: 101,
    })
    for (const [k, v] of [['b', 202], ['c', 303], ['d', 404], ['e', 505]] as const) {
      engine.feedback('reader', {
        kind: 'example', id: 'ex-' + k, source: 'oracle', contract: 'impossible',
        description: 'Arbitrary mapping', input: k, expected: v,
      })
    }
    assert.equal(school.current('impossible'), undefined)
  } finally {
    db.close()
  }
})
