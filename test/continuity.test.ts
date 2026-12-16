import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { Engine, Store, School, Practice, options, dispatch } from '../src/index.ts'
import type { Model } from '../src/index.ts'
const who = { world: 'trial', agent: 'keeper' }
const evidence = JSON.parse(readFileSync(new URL('../evidence/agent.json', import.meta.url), 'utf8'))
const scores = JSON.parse(readFileSync(new URL('../evidence/trial.json', import.meta.url), 'utf8'))
const fixture = (model: Model) => {
  const db = new Store()
  db.restore(who, evidence, scores.digest)
  return new Engine(db, {
    roles: { keeper: { mission: 'Use exact values when known.' } },
    models: { default: model },
    world: who.world,
    limits: { calls: 2 },
  })
}
test('transferred knowledge and procedures replay in a fresh database', () => {
  const e = fixture({
    id: 'none',
    async decide() {
      throw Error()
    },
  })
  const m = e.mind('keeper'),
    s = e.school('keeper')
  for (const row of scores.retrieval) assert.equal(m.resolve(row.station).value ?? null, row.resolved)
  for (const row of scores.procedural)
    assert.deepEqual(dispatch(s, row.input, ['badge', 'total', 'readings']).receipt?.output, row.expected)
})
test('reference interface returns exact values and rejects shape-only matches', async () => {
  const e = fixture({
    id: 'selector',
    async decide(ctx) {
      return options(ctx)[0]?.action ?? { op: 'abstain', reason: 'No eligible match' }
    },
  })
  const run = (q: string, x: any = null) => e.drive(e.start('keeper', q, x).id)
  assert.equal((await run('marker for Birch')).frames[0].result, 'CLOUD')
  assert.equal((await run('apply total', [3, 3, 7])).frames[0].result, 10)
  assert.equal((await run('Translate this text', 'a|b')).status, 'abstained')
})
test('a superseded citation cannot commit after a model returns', async () => {
  const e = fixture({
    id: 'late',
    async decide(ctx) {
      const action = options(ctx)[0].action
      e.mind('keeper').observe(
        { key: 'Birch', kind: 'fact', value: 'new', text: 'new', source: 'correction' },
        true,
      )
      return action
    },
  })
  const result = await e.step(e.start('keeper', 'marker for Birch').id)
  assert.equal(result.frames[0].trace[0].op, 'rejected')
  assert.equal(result.frames[0].result, undefined)
})
test('practice repairs a verified counterexample and the bad version stays inactive', () => {
  const db = new Store(),
    s = new School(db, who),
    p = new Practice(s)
  const ex = { contract: 'extract', description: 'last uppercase field', source: 'oracle' }
  const oracle = (x: string) => x.split('|').at(-1)!.trim().toUpperCase()
  for (const x of ['q|oak', 'r|fern', 'a|b|reed', 'w|leaf', 'z|petal']) p.review(ex, x, oracle(x))
  const r = s.apply(ex.contract, 'x| amber ')
  assert.equal(p.review(ex, r.input, 'AMBER', r.id).active, null)
  p.review(ex, 'x| blue ', 'BLUE')
  p.review(ex, 'z| red ', 'RED')
  assert.notEqual(s.current(ex.contract)!.id, r.skill)
  assert.throws(() => s.apply(ex.contract, 'q|z', r.skill))
  assert.equal(s.apply(ex.contract, 'x| amber ').output, 'AMBER')
})
test('host stream handles malformed requests and operates without a cloud provider', () => {
  const input = ['?', '{"id":2,"op":"compute","program":[["sum"]],"input":[1,2]}', '{"op":"describe"}'].join(
    '\n',
  )
  const child = spawnSync(process.execPath, ['src/cli.ts'], {
    input,
    encoding: 'utf8',
    windowsHide: true,
    cwd: new URL('../', import.meta.url),
  })
  const rows = child.stdout
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  assert.equal(child.status, 0)
  assert.equal(rows[0].ok, false)
  assert.equal(rows[1].result, 3)
  assert.equal(rows[2].result.name, 'continuum')
})
