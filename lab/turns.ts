/** A scripted handoff. The successor reads the committed observation, with no access to the original controller. */
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Practice, Store, canonical } from '../src/index.ts'
import type { Host, Model, Value } from '../src/index.ts'

const ticket = 'east| moss '
const exercise = { contract: 'ticket', description: 'Uppercase the trimmed last field', source: 'demo.independent-check' }
const expected = (s: string) => s.split('|').at(-1)!.trim().toUpperCase()
const world = 'demo'
const roles = { analyst: { mission: 'Verify the last field before returning it', tools: ['example'] } }
const initial: Model = {
  id: 'proposer',
  async decide(c) {
    switch (c.observations.length) {
      case 0: return { op: 'propose', contract: 'ticket', program: [['upper'], ['split', '|'], ['at', -1]] }
      case 1: return { op: 'apply', contract: 'ticket', input: c.input }
      case 2: return { op: 'tool', name: 'example', input: c.input }
      default: throw Error('unexpected extra call')
    }
  },
}
function output(v: Value) {
  assert(v && typeof v === 'object' && !Array.isArray(v) && typeof v.output === 'string')
  return v.output
}
const successor: Model = {
  id: 'reader',
  async decide(c) {
    const receipt = c.observations.find(o => o.op === 'apply')
    const example = c.observations.find(o => o.op === 'tool')
    if (receipt && example && output(receipt.result) === output(example.result))
      return { op: 'answer', value: output(receipt.result) }
    return { op: 'abstain', reason: 'The receipt disagrees with the example. Request independent grading.' }
  },
}
function host(controller: Model): Host {
  return {
    world, roles, models: { default: controller },
    tools: {
      example: { mode: 'pure', version: '1', description: 'One synthetic example for comparison',
        async run(input) { return expected(String(input)) } },
    },
  }
}

using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-turns-'))
const file = join(dir.path, 'demo.sqlite')
const first = new Store(file)
let id: string, skill: string
try {
  const engine = new Engine(first, host(initial))
  const school = engine.school('analyst'), practice = new Practice(school)
  for (const input of ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed'])
    practice.review(exercise, input, expected(input))
  skill = school.current('ticket')!.id
  id = engine.start('analyst', exercise.description, ticket).id
  for (let n = 0; n < 4; n++) await engine.step(id) // Three decisions plus the pure tool dispatch.
  assert.equal(engine.read(id).spent, 3)
  assert.equal(engine.learning(id).pending.length, 4)
} finally {
  first.close()
}

const second = new Store(file)
try {
  const receiver = new Engine(second, host(successor))
  const job = await receiver.drive(id)
  assert.equal(job.spent, 4)
  assert.equal(job.status, 'abstained')
  const trace = job.frames[0].trace
  const actual = output(trace[1].result), reference = output(trace[2].result)
  assert.equal(actual, ' MOSS ')
  assert.equal(reference, 'MOSS')
  assert.equal(receiver.school('analyst').current('ticket')!.id, skill)
  // The host can still inspect this run with no controller registered.
  const report = new Engine(second, { world, roles: { analyst: { mission: 'Inspect only' } }, models: {} }).learning(id)
  assert.deepEqual(report.events.map(e => e.outcome), ['propose', 'apply', 'tool', 'result', 'abstain'])
  assert.deepEqual([report.missing, report.unexpected], [[], []])
  assert.equal(report.pending.length, 4)
  if (process.argv.includes('--json')) {
    console.log(canonical(report))
  } else {
    console.log('Input ' + JSON.stringify(ticket) + '   receipt ' + JSON.stringify(actual) + '   example ' + JSON.stringify(reference))
    for (const e of report.events) {
      if (e.outcome === 'abstain') console.log('SQLite reopened with a different controller')
      const checks = report.pending.filter(p => p.event === e.key).map(p => p.checker)
      console.log(['r' + e.rev, e.phase, e.outcome, e.disposition, e.reason, ...checks].join('  '))
    }
    console.log(job.frames[0].result)
    console.log('4 controller calls, 5 events, 4 pending checks, 0 coverage discrepancies. Original skill unchanged.')
  }
} finally {
  second.close()
}
