import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Engine, Store } from '../src/index.ts'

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
