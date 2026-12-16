/** Offline executable example. These two controllers are scripts. The separate transfer trial uses real models. */
import assert from 'node:assert/strict'
import { Engine, Store, Practice, Mind, School } from '../src/index.ts'
import type { Model, Host } from '../src/index.ts'
const out = (stage: string, data: unknown) => console.log(JSON.stringify({ stage, data }))
const owner = { world: 'demo', agent: 'analyst' }
const first = new Store()
const mind = new Mind(first, owner)
mind.observe({
  kind: 'fact',
  key: 'station',
  value: 'iris',
  text: 'The current station is iris.',
  source: 'demo.sensor',
})
const school = new School(first, owner)
const practice = new Practice(school)
const exercise = {
  contract: 'ticket',
  description: 'Uppercase the trimmed last field',
  source: 'demo.independent-check',
}
const oracle = (input: string) => input.split('|').at(-1)!.trim().toUpperCase()
for (const input of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed'])
  practice.review(exercise, input, oracle(input))
const initial = school.current('ticket')!
out('learned', initial.program)
const tricky = 'east| moss '
const failure = school.apply('ticket', tricky)
assert.notEqual(failure.output, oracle(tricky))
const result = practice.review(exercise, tricky, oracle(tricky), failure.id)
assert.equal(result.active, null)
out('quarantined', { wrong: failure.output, correct: oracle(tricky), active: result.active })
for (const input of ['dock| birch ', 'lake| sand ']) practice.review(exercise, input, oracle(input))
const repaired = school.current('ticket')!
assert(repaired && repaired.hash !== initial.hash)
out('repaired', { program: repaired.program, proof: repaired.proof })
const capsule = first.pack(owner)
first.close()

const store = new Store()
store.restore(owner, capsule, capsule.digest)
let deliveries = 0
const planner: Model = {
  id: 'scripted-planner',
  async decide(c) {
    if (c.agent === 'chief')
      return {
        op: 'delegate',
        tasks: [
          {
            agent: 'analyst',
            goal: 'Format this ticket with the learned contract.',
            input: 'station| amber ',
          },
          { agent: 'reviewer', goal: 'Review structure.', input: { fields: 2 } },
        ],
      }
    throw Error('unexpected turn')
  },
}
const receiver: Model = {
  id: 'scripted-receiver',
  async decide(c) {
    const last = c.observations.at(-1)
    if (c.agent === 'analyst' && !last) return { op: 'apply', contract: 'ticket', input: c.input }
    if (c.agent === 'reviewer') return { op: 'answer', value: 'two fields' }
    if (c.agent === 'chief' && last?.op === 'delegate')
      return { op: 'tool', name: 'publish', input: last.result }
    return { op: 'answer', value: last?.result ?? null }
  },
}
const host: Host = {
  world: 'demo',
  models: { default: planner },
  roles: {
    chief: {
      mission: 'Delegate work and request publication',
      team: ['analyst', 'reviewer'],
      tools: ['publish'],
    },
    analyst: { mission: 'Use the verified ticket rule' },
    reviewer: { mission: 'Check field count' },
  },
  tools: {
    publish: {
      mode: 'effect',
      version: '1',
      description: 'In-memory demonstration sink',
      async run(input) {
        deliveries++
        return { delivered: input }
      },
    },
  },
}
const engine = new Engine(store, host)
const job = engine.start('chief', 'Deliver the example ticket')
await engine.step(job.id)
host.models.default = receiver
const replacement = new Engine(store, host)
assert.equal((await replacement.drive(job.id)).status, 'approval')
const request = replacement.pending(job.id)[0]
assert(JSON.stringify(request.input).includes('AMBER'))
assert.equal(deliveries, 0)
out('handoff', { capsule: capsule.digest, request })
replacement.decideEffect(job.id, request.digest!, true)
const finished = await replacement.drive(job.id)
assert.equal(finished.status, 'done')
assert.equal(deliveries, 1)
out('completed', {
  status: finished.status,
  controllerCalls: finished.spent,
  deliveries,
  result: finished.frames[0].result,
})
store.close()
