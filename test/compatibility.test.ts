import assert from 'node:assert/strict'
import { mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { Engine, Store, canonical, options, sha, uid } from '../src/index.ts'
import type { Host, Job, Model } from '../src/index.ts'

const host = (decide: Model['decide']): Host => ({
  world: 'lab',
  roles: { keeper: { mission: 'Use the available evidence.' } },
  models: { default: { id: 'successor', decide } },
})

// Write a v0.1.0 checkpoint before Store has a chance to initialize the new schema.
function legacyRun(path: string) {
  const id = uid(),
    frame = uid(),
    agent = 'keeper',
    goal = 'sum the list',
    model = 'original'
  const action = { op: 'compute', program: [['sum']], input: [1, 2] }
  const job: Job = {
    id,
    owner: agent,
    world: 'lab',
    created: 1,
    expires: 600001,
    rev: 3,
    status: 'ready',
    spent: 1,
    budget: {
      calls: 4,
      frames: 12,
      depth: 3,
      parallel: 3,
      contextBytes: 16000,
      deadlineMs: 600000,
      timeoutMs: 45000,
    },
    frames: [
      {
        id: frame,
        agent,
        goal,
        model,
        parent: null,
        input: action.input,
        status: 'ready',
        steps: 1,
        depth: 0,
        trace: [{ op: 'compute', result: 3 }],
      },
    ],
  }
  const step = { agent, model, frame }
  const context = canonical({
    agent,
    goal,
    mission: 'Use the available evidence.',
    input: action.input,
    memories: { hits: [], conflicts: [], bytes: 26 },
    observations: [],
    omitted: 0,
    tools: [],
    team: [],
    skills: [],
    remaining: 4,
  })
  const journal = [
    { at: 1, rev: 1, kind: 'started', status: 'ready', detail: { agent, goal } },
    {
      at: 2,
      rev: 2,
      kind: 'reserved',
      status: 'thinking',
      detail: [{ ...step, contextHash: sha(context), used: [], bytes: Buffer.byteLength(context) }],
    },
    { at: 3, rev: 3, kind: 'checkpoint', status: 'ready', detail: [{ ...step, action }] },
  ]
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      CREATE TABLE runs(id TEXT PRIMARY KEY,owner TEXT NOT NULL,rev INTEGER NOT NULL,state TEXT NOT NULL);
      CREATE TABLE journal(run TEXT NOT NULL,seq INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(run,seq));
    `)
    db.prepare('INSERT INTO runs VALUES(?,?,?,?)').run(id, job.world, job.rev, canonical(job))
    const insert = db.prepare('INSERT INTO journal VALUES(?,?,?)')
    for (const entry of journal) insert.run(id, entry.rev, canonical(entry))
  } finally {
    db.close()
  }
  return { id, journal }
}

test('migration preserves old checkpoints and starts accounting at the first new revision', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-'))
  const path = join(dir.path, 'legacy.sqlite')
  const { id, journal } = legacyRun(path)
  let calls = 0
  const config = host(async ({ observations }) => {
    calls++
    return { op: 'answer', value: observations[0].result }
  })
  const db = new Store(path, () => 4)
  try {
    const engine = new Engine(db, config)
    const initial = engine.learning(id)
    assert.equal(initial.firstRevision, null)
    assert.deepEqual(initial.events, [])
    assert.deepEqual(initial.missing, [])
    assert.deepEqual(initial.pending, [])
    assert.deepEqual(engine.journal(id), journal)
    assert.equal((await engine.drive(id)).frames[0].result, 3)
    assert.deepEqual(engine.journal(id).slice(0, 3), journal)
  } finally {
    db.close()
  }
  const reopened = new Store(path, () => 5)
  try {
    const engine = new Engine(reopened, config)
    assert.equal((await engine.drive(id)).rev, 5)
    assert.equal(calls, 1)
    const report = engine.learning(id)
    assert.equal(report.firstRevision, 4)
    assert.deepEqual(report.events.map((e) => [e.rev, e.outcome]), [[5, 'answer']])
    assert.deepEqual(report.missing, [])
    assert.deepEqual(report.unexpected, [])
  } finally {
    reopened.close()
  }
})

test('an archived capsule serves exact answers without extra calls or exported learning metadata', async (t) => {
  const db = new Store()
  t.after(() => db.close())
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL('../evidence/' + name, import.meta.url), 'utf8'))
  let calls = 0
  const engine = new Engine(
    db,
    host(async (ctx) => {
      calls++
      return options(ctx)[0].action
    }),
  )
  const scope = engine.scope('keeper')
  db.restore(scope, read('agent.json'), read('trial.json').digest)
  const before = db.pack(scope)
  const { id } = engine.start('keeper', 'marker for Birch')
  assert.equal((await engine.drive(id)).frames[0].result, 'CLOUD')
  assert.deepEqual(engine.learning(id).events.map((e) => e.outcome), ['cite'])
  assert.deepEqual(db.pack(scope), before)
  assert.equal(calls, 1)
  const replay = engine.start('keeper', 'apply total', [3, 3, 7])
  assert.equal((await engine.drive(replay.id)).frames[0].result, 10)
  assert.deepEqual(engine.learning(replay.id).events.map((e) => e.outcome), ['perform'])
  assert.deepEqual(db.entries(scope, before.entries.length).map((e) => e.kind), ['applied'])
  assert.equal(calls, 2)
})
