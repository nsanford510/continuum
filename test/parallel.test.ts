import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Engine, Store } from '../src/index.ts'
import type { Model } from '../src/index.ts'

for (const reverse of [false, true]) {
  const orderName = reverse ? 'reverse' : 'declared'
  test(`sibling outcomes retain frame attribution in ${orderName} completion order`, async (t) => {
    const db = new Store(':memory:', () => 100)
    t.after(() => db.close())
    const local = Promise.withResolvers<void>()
    const remote = Promise.withResolvers<void>()
    const completed: string[] = []
    const model: Model = {
      id: 'scripted',
      async decide({ agent, goal, observations }) {
        if (goal === 'coordinate') {
          if (observations.length) return { op: 'answer', value: 'finished' }
          return {
            op: 'delegate',
            tasks: [
              { agent: 'lead', goal: 'check local record', input: null },
              { agent: 'peer', goal: 'check other record', input: null },
            ],
          }
        }
        await (agent === 'lead' ? local : remote).promise
        completed.push(agent)
        return agent === 'lead'
          ? { op: 'abstain', reason: 'missing record' }
          : { op: 'answer', value: 'private-peer-report' }
      },
    }
    const engine = new Engine(db, {
      world: 'lab',
      roles: { lead: { mission: 'coordinate', team: ['lead', 'peer'] }, peer: { mission: 'check' } },
      models: { default: model },
    })
    const { id } = engine.start('lead', 'coordinate')
    const [parent, first, second] = (await engine.step(id)).frames
    const siblings = engine.step(id)
    const order = reverse ? [remote, local] : [local, remote]
    order[0].resolve()
    order[1].resolve()
    const checkpoint = await siblings
    assert.deepEqual(completed, reverse ? ['peer', 'lead'] : ['lead', 'peer'])
    assert.equal((await engine.drive(id)).spent, 4)
    const { events, missing, unexpected } = engine.learning(id)
    assert.deepEqual(missing, [])
    assert.deepEqual(unexpected, [])
    assert.equal(events.length, 5)
    assert.equal(new Set(events.map((e) => e.key)).size, 5)
    const batch = events.filter((e) => e.rev === checkpoint.rev)
    assert.equal(batch.length, 3)
    const a = batch.find((e) => e.frame === first.id)!
    const b = batch.find((e) => e.frame === second.id)!
    assert.deepEqual([a.phase, a.agent, a.outcome], ['frame', 'lead', 'abstain'])
    assert.deepEqual([b.phase, b.agent, b.outcome], ['frame', 'peer', 'answer'])
    const joins = events.filter((e) => e.phase === 'join')
    assert.equal(joins.length, 1)
    const [join] = joins
    assert.deepEqual([join.frame, join.agent, join.rev], [parent.id, 'lead', checkpoint.rev])
    assert.deepEqual(join.refs, [a.key])
    assert.doesNotMatch(JSON.stringify(join), /private-peer-report/)
  })
}

test('a parent joins once and links child outcomes from different checkpoints', async (t) => {
  const db = new Store(':memory:', () => 100)
  t.after(() => db.close())
  const model: Model = {
    id: 'single-slot',
    async decide({ goal }) {
      if (goal !== 'split') return { op: 'answer', value: 'same text' }
      return {
        op: 'delegate',
        tasks: ['first', 'second'].map((goal) => ({ agent: 'lead', goal, input: null })),
      }
    },
  }
  const engine = new Engine(db, {
    world: 'lab',
    roles: { lead: { mission: 'coordinate', team: ['lead'] } },
    models: { default: model },
    limits: { parallel: 1 },
  })
  const { id } = engine.start('lead', 'split')
  const [parent, first, second] = (await engine.step(id)).frames
  const early = await engine.step(id)
  assert.equal(early.frames[0].status, 'join')
  assert.equal(engine.learning(id).events.some((e) => e.phase === 'join'), false)
  const last = await engine.step(id)
  assert.equal(last.frames[0].status, 'ready')
  const { events } = engine.learning(id)
  const a = events.find((e) => e.frame === first.id && e.rev === early.rev)!
  const b = events.find((e) => e.frame === second.id && e.rev === last.rev)!
  assert.notEqual(a.key, b.key)
  const joins = events.filter((e) => e.phase === 'join')
  assert.equal(joins.length, 1)
  assert.deepEqual([joins[0].frame, joins[0].rev], [parent.id, last.rev])
  assert.deepEqual(joins[0].refs.toSorted(), [a.key, b.key].sort())
})
