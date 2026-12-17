import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Engine, Practice, Store } from '../src/index.ts'
import type { LearningTimeline } from '../src/index.ts'

test('a timeline contains only the owner’s events and omits content and evidence identifiers', async (t) => {
  const db = new Store()
  t.after(() => db.close())
  const engine = new Engine(db, {
    world: 'lab',
    roles: {
      lead: { mission: 'Coordinate', team: ['peer'] },
      peer: { mission: 'Read' },
    },
    models: {
      default: {
        id: 'private-controller',
        async decide(c) {
          if (c.agent === 'lead' && !c.observations.length)
            return { op: 'delegate', tasks: [{ agent: 'peer', goal: 'private-query', input: null }] }
          return { op: 'answer', value: 'private-output' }
        },
      },
    },
  })
  const run = await engine.drive(engine.start('lead', 'private-goal', 'private-input').id)
  const result: LearningTimeline = engine.timeline('lead', run.id)
  assert.equal(result.schema, 'learning-timeline/1')
  assert.equal(result.coverage, 'complete')
  assert.deepEqual(result.turns.map((x) => x.operation), ['delegate', 'join', 'answer'])
  assert.equal(result.turns.at(-1)?.checks[0].state, 'pending')
  assert.doesNotMatch(JSON.stringify(result), /private-|peer|target|refs|source/)
  assert.throws(() => engine.timeline('peer', run.id), /unknown run/)
})

test('a delayed verdict preserves the original commit decision without changing run revision and works over NDJSON', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-timeline-'))
  const file = join(dir.path, 'timeline.sqlite')
  let now = 1_700_000_000_000
  const db = new Store(file, () => now)
  let runId = ''
  try {
    const engine = new Engine(db, {
      world: 'lab',
      roles: { reader: { mission: 'Uppercase the trimmed last field' } },
      models: {
        default: {
          id: 'controller',
          async decide(c) {
            return { op: 'perform', contract: 'ticket', version: c.skills[0].version }
          },
        },
      },
    })
    const practice = new Practice(engine.school('reader'))
    for (const sample of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed']) {
      practice.review(
        { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'fixture' },
        sample,
        sample.split('|').at(-1)!.toUpperCase(),
      )
    }
    const done = await engine.drive(engine.start('reader', 'Format ticket', 'east| moss ').id)
    runId = done.id
    const before = engine.timeline('reader', runId)
    assert.equal(before.status, 'done')
    assert.equal(before.revision, 3)
    assert.equal(before.turns.length, 1)
    assert.equal(before.turns[0].disposition, 'candidate')
    assert.deepEqual(
      before.turns[0].checks.map((c) => [c.checker, c.state]),
      [
        ['grade-receipt/1', 'pending'],
        ['check-selection/1', 'pending'],
      ],
    )
    assert.deepEqual(before.turns[0].verdicts, [])

    const [event] = engine.learning(runId).events
    const version = engine.school('reader').current('ticket')!.id
    now += 100
    engine.feedback('reader', {
      kind: 'grade',
      id: 'grade-1',
      source: 'oracle',
      contract: 'ticket',
      version,
      receipt: event.refs[0],
      expected: 'MOSS',
    })

    const after = engine.timeline('reader', runId)
    assert.equal(after.revision, before.revision)
    assert.equal(after.turns[0].disposition, 'candidate')
    assert.deepEqual(
      after.turns[0].checks.map((c) => [c.checker, c.state]),
      [
        ['grade-receipt/1', 'completed'],
        ['check-selection/1', 'pending'],
      ],
    )
    assert.deepEqual(after.turns[0].verdicts, [
      { at: now, kind: 'grade', verdict: 'conflict', stale: false, suspended: true },
    ])
  } finally {
    db.close()
  }

  const cli = spawnSync(
    process.execPath,
    ['src/cli.ts', '--db', file, '--world', 'lab', '--agent', 'reader'],
    {
      input: JSON.stringify({ id: 'view-1', op: 'timeline', agent: 'reader', run: runId }) + '\n',
      encoding: 'utf8',
    },
  )
  assert.equal(cli.status, 0, cli.stderr)
  const reply = JSON.parse(cli.stdout.trim())
  assert.equal(reply.id, 'view-1')
  assert.equal(reply.ok, true)
  assert.equal(reply.result.schema, 'learning-timeline/1')
  assert.equal(reply.result.turns[0].verdicts[0].suspended, true)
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
