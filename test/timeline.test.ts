import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Practice, Store } from '../src/index.ts'
import type { LearningTimeline } from '../src/index.ts'

test('a timeline contains only the owner’s events and omits content and evidence identifiers', async t => {
  const db = new Store()
  t.after(() => db.close())
  const engine = new Engine(db, {
    world: 'lab', roles: {
      lead: { mission: 'Coordinate', team: ['peer'] },
      peer: { mission: 'Read' },
    },
    models: { default: { id: 'private-controller', async decide(c) {
      if (c.agent === 'lead' && !c.observations.length)
        return { op: 'delegate', tasks: [{ agent: 'peer', goal: 'private-query', input: null }] }
      return { op: 'answer', value: 'private-output' }
    } } },
  })
  const run = await engine.drive(engine.start('lead', 'private-goal', 'private-input').id)
  const result = engine.timeline('lead', run.id)
  assert.equal(result.schema, 'learning-timeline/1')
  assert.equal(result.coverage, 'complete')
  assert.deepEqual(result.turns.map(x => x.operation), ['delegate', 'join', 'answer'])
  assert.equal(result.turns.at(-1)?.checks[0].state, 'pending')
  assert.doesNotMatch(JSON.stringify(result), /private-|peer|target|refs|source/)
  assert.throws(() => engine.timeline('peer', run.id), /unknown run/)
})

test('the JSON host shows a late suspension on the original turn without advancing the run', async () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'timeline-'))
  const path = join(tmp.path, 'state.sqlite')
  const db = new Store(path)
  const agent = 'reader'
  const engine = new Engine(db, { world: 'demo', roles: { reader: { mission: 'Check text' } }, models: {} })
  const practice = new Practice(engine.school(agent))
  const task = { contract: 'caps', description: 'Uppercase text', source: 'private-training' }
  for (const s of ['a','b','c','d','e']) practice.review(task, s, s.toUpperCase())
  const version = engine.school(agent).current('caps')!.id
  engine.host.models.default = { id: 'local', async decide() { return { op: 'perform', contract: 'caps', version } } }
  const job = await engine.drive(engine.start(agent, 'Uppercase text', ' private-value ').id)
  const [receipt] = engine.learning(job.id).events[0].refs
  const before = engine.timeline(agent, job.id)
  assert.equal(before.status, 'done')
  assert.deepEqual(before.turns[0].verdicts, [])
  db.close()
  const requests = [
    { op: 'feedback', agent, event: { id: 'private-label', source: 'private-review', kind: 'grade',
      version, receipt, contract: 'caps', expected: 'PRIVATE-VALUE' } },
    { id: 'after', op: 'timeline', agent, run: job.id },
  ]
  const stdout = execFileSync(process.execPath, ['src/cli.ts', '--db', path, '--world', 'demo', '--agent', agent],
    { input: requests.map(r => JSON.stringify(r)).join('\n') + '\n', encoding: 'utf8' })
  const [grade, view] = stdout.trim().split('\n').map(line => JSON.parse(line))
  assert(grade.ok && view.ok)
  assert.equal(view.id, 'after')
  assert.equal(view.result.revision, before.revision)
  const [turn] = (view.result as LearningTimeline).turns
  assert.equal(turn.disposition, 'candidate')
  assert.equal(turn.verdicts[0].verdict, 'conflict')
  assert.equal(turn.verdicts[0].suspended, true)
  assert.equal(turn.checks.find(c => c.checker === 'grade-receipt/1')?.state, 'completed')
  assert.equal(turn.checks.find(c => c.checker === 'check-selection/1')?.state, 'pending')
  assert.doesNotMatch(JSON.stringify(view), /private-|"receipt"|target|refs|source/i)
})
