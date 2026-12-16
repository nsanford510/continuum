import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Practice, Store } from '../src/index.ts'
import type { Host } from '../src/index.ts'
import { commitLearning } from '../src/learning.ts'

for (const [stage, trigger, failure] of [
  ['after reduction', "BEFORE INSERT ON journal WHEN json_extract(NEW.body,'$.kind')='checkpoint'", "SELECT RAISE(ABORT, 'checkpoint fault')"],
  ['during review enqueue', 'BEFORE INSERT ON review_job', "SELECT RAISE(ABORT, 'review fault')"],
  ['after learning insert', 'AFTER INSERT ON learning_event', "SELECT RAISE(ABORT, 'learning fault')"],
  ['with a missing decision', 'AFTER INSERT ON learning_event', 'DELETE FROM learning_event WHERE key=NEW.key'],
  ['with a misattributed decision', 'AFTER INSERT ON learning_event', "UPDATE learning_event SET frame='other' WHERE key=NEW.key"],
]) {
  test('rollback ' + stage + ' leaves only the reservation and permits recovery', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-atomic-'))
    const path = join(dir.path, 'atomic.sqlite')
    let now = 1000, calls = 0
    const host: Host = {
      world: 'lab',
      roles: { reader: { mission: 'Use the verified program' } },
      models: { default: { id: 'receiver', async decide(c) {
        calls++
        return { op: 'perform', contract: 'caps', version: c.skills[0].version }
      } } },
    }
    const db = new Store(path, () => now)
    const engine = new Engine(db, host)
    const scope = engine.scope('reader')
    const practice = new Practice(engine.school('reader'))
    for (const input of ['bay', 'west', 'elm', 'east', 'pool'])
      practice.review({ contract: 'caps', description: 'Make uppercase', source: 'fixture' }, input, input.toUpperCase())
    const before = db.pack(scope)
    const { id } = engine.start('reader', 'Apply caps', 'amber')
    try {
      db.db.exec(`CREATE TEMP TRIGGER inject ` + trigger + ` BEGIN ` + failure + `; END;`)
      await assert.rejects(engine.step(id), /fault|coverage/)
      assert.equal(engine.read(id).status, 'thinking')
      assert.deepEqual(engine.journal(id).map(row => row.kind), ['started', 'reserved'])
      assert.deepEqual(db.pack(scope), before)
      assert.equal(db.list(scope, 'attempt').length, 0)
      for (const table of ['candidate', 'review_job', 'learning_event'])
        assert.deepEqual(db.rows('SELECT * FROM ' + table), [])
      now = engine.read(id).lease!.until
    } finally {
      db.close()
    }
    const next = new Store(path, () => now)
    try {
      const receiver = new Engine(next, host)
      const done = await receiver.drive(id)
      assert.equal(done.frames[0].result, 'AMBER')
      assert.equal(calls, 2)
      const report = receiver.learning(id)
      assert.deepEqual(report.events.map(e => e.rev), [done.rev])
      assert.equal(next.list(scope, 'attempt').length, 1)
      assert.deepEqual(report.pending.map(x => x.checker).sort(), ['check-selection/1', 'grade-receipt/1'])
      assert.deepEqual(report.missing, [])
      assert.deepEqual(report.unexpected, [])
    } finally {
      next.close()
    }
  })
}

test('a checkpoint rejects incomplete or misattributed coverage even when counts match', () => {
  const db = new Store()
  try {
    const run = { world: 'lab', id: 'run', rev: 3 }
    const frame = { agent: 'reader', frame: 'a' }
    const step = { ...frame, action: { op: 'abstain', reason: 'unknown' }, model: 'one' }
    const transition = { kind: 'checkpoint' as const, detail: [step], joins: [] }
    const observation = { ...frame, retain: true, goal: 'read', input: null,
      phase: 'frame' as const, result: { kind: 'abstain' as const } }
    const commit = (list: typeof observation[]) =>
      db.transaction(() => commitLearning(db, run, transition, list, 'local/1', 1000))
    for (const list of [[], [{ ...observation, frame: 'b' }], [observation, observation]])
      assert.throws(() => commit(list), /coverage/)
    commit([observation])
    commit([observation])
    assert.throws(() => commit([{ ...observation, goal: 'different' }]), /content mismatch/)
    assert.equal(db.rows('SELECT key FROM learning_event').length, 1)
  } finally {
    db.close()
  }
})

test('the diagnostic detects a substituted event key without changing the run or writing data', async () => {
  const db = new Store()
  try {
    const e = new Engine(db, {
      world: 'lab', roles: { reader: { mission: 'Read' } },
      models: { default: { id: 'reader', async decide() { return { op: 'answer', value: 'BASIL' } } } },
    })
    const { id } = await e.drive(e.start('reader', 'Read the registry').id)
    const [event] = e.learning(id).events
    db.run('UPDATE learning_event SET key=? WHERE key=?', 'substituted', event.key)
    db.db.exec('PRAGMA query_only=ON')
    const report = e.learning(id)
    assert.deepEqual(report.missing, [event.key])
    assert.deepEqual(report.unexpected, ['substituted'])
    assert.equal(report.events.length, 1)
  } finally {
    db.close()
  }
})
