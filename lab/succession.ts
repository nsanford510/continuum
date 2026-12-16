/** Synthetic M2 experiment. The two controllers have no access to the trusted fixture or its labels. */
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, Store, canonical } from '../src/index.ts'
import type { Host, Model, Value } from '../src/index.ts'

const world = 'demo', agent = 'analyst', contract = 'ticket'
const description = 'Uppercase the trimmed last field'
const ticket = 'east| moss '
const expected = (input: string) => input.split('|').at(-1)!.trim().toUpperCase()

// Exercise even commits inside step(), including the reservation and dispatch.
// The live caller can continue, but its SQLite connection cannot carry state across commits.
class ReopeningStore extends Store {
  file?: string
  reopens = 0
  override transaction<T>(fn: () => T): T {
    const file = this.db.isTransaction ? undefined : this.file
    const result = super.transaction(fn)
    if (file) {
      this.close()
      this.db = new Store(file, this.clock).db
      this.reopens++
    }
    return result
  }
}

function output(value: Value) {
  assert(value && typeof value === 'object' && !Array.isArray(value) && typeof value.output === 'string')
  return value.output
}

async function scenario(restart: boolean) {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-succession-'))
  const file = join(dir.path, 'tickets.sqlite')
  const db = new ReopeningStore(file, () => 1000)
  if (restart) db.file = file
  const counts = { calls: 0, checks: 0, deliveries: 0 }
  const author: Model = {
    id: 'author',
    async decide(c) {
      counts.calls++
      if (!c.observations.length) return { op: 'apply', contract, input: c.input }
      return { op: 'tool', name: 'example', input: c.input }
    },
  }
  const successor: Model = {
    id: 'successor',
    async decide(c) {
      counts.calls++
      if (c.goal === 'Deliver the checked output') {
        if (!c.observations.length) return { op: 'tool', name: 'deliver', input: c.input }
        return { op: 'answer', value: output(c.observations[0].result) }
      }
      if (c.observations.length) {
        const [receipt, example] = c.observations
        if (output(receipt.result) !== output(example.result))
          return { op: 'abstain', reason: 'The example and program disagree.' }
      }
      const match = c.skills.find(s => s.contract === contract && s.compatible)
      return match
        ? { op: 'perform', contract, version: match.version }
        : { op: 'abstain', reason: 'No current version.' }
    },
  }
  const host: Host = {
    world, roles: { analyst: { mission: description, tools: ['example', 'deliver'] } },
    models: { default: author },
    tools: {
      example: {
        mode: 'pure', version: '1', description: 'One unverified example',
        async run(input) { return input === ticket ? 'MOSS' : null },
      },
      deliver: {
        mode: 'effect', version: '1', description: 'In-memory test delivery',
        async run(input) { counts.deliveries++; return input },
      },
    },
  }
  try {
    let engine = new Engine(db, host)
    const label = (input: string, id: string) => engine.feedback(agent, {
      kind: 'example', source: 'training', id, contract, description, input, expected: expected(input),
    })
    const active = () => engine.school(agent).current(contract)
    const examples = ['bay|fern', 'west|pine', 'pond|elm|leaf', 'east|oak', 'pool|reed']
    examples.forEach((s, i) => label(s, 'initial-' + i))
    const old = active()!
    const { id } = engine.start(agent, description, ticket)
    await engine.step(id) // Apply
    await engine.step(id) // Request an example
    await engine.step(id) // Observe the example
    host.models = { default: successor }
    engine = new Engine(db, host)
    const stopped = await engine.drive(id)
    const [receipt, example] = stopped.frames[0].trace
    const before = { hash: old.hash, status: stopped.status, output: output(receipt.result), example: output(example.result) }
    const open = engine.learning(id)
    assert.equal(before.status, 'abstained')
    assert.equal(active()?.id, old.id)
    assert.equal(open.feedback.length, 0)
    assert(open.pending.some(p => p.checker === 'grade-receipt/1'))

    // Only now does an authorized source become available. Reopening the engine drains the due work.
    host.fixtures = { analyst: { ticket: {
      source: 'oracle', version: '1',
      check(input: Value, receiptId: string) {
        counts.checks++
        assert.equal(typeof input, 'string')
        return { id: 'oracle.' + receiptId, expected: expected(String(input)) }
      },
    } } }
    engine = new Engine(db, host)
    const reviewed = engine.learning(id)
    assert.deepEqual(reviewed.events, open.events)
    assert.deepEqual(reviewed.feedback.map(f => f.verdict), ['conflict'])
    assert.equal(counts.checks, 1)
    assert.equal(active(), undefined)
    const correction = { verdict: reviewed.feedback[0].verdict, active: active()?.hash ?? null }
    assert.throws(() => engine.school(agent).apply(contract, ticket, old.id))

    label('dock| birch ', 'fresh-1')
    assert.equal(active(), undefined)
    label('lake| sand ', 'fresh-2')
    const fixed = active()!
    assert.notEqual(fixed.hash, old.hash)
    const regressions = engine.school(agent).cases(contract)
      .filter(c => c.split === 'regression')
      .map(({ input, expected }) => ({ input, expected }))

    // The model sees only the currently eligible version. The direct path has no provider at all.
    engine = new Engine(db, host)
    const inherited = await engine.drive(engine.start(agent, description, 'station| amber ').id)
    assert.equal(inherited.frames[0].result, 'AMBER')
    assert.deepEqual(engine.learning(inherited.id).feedback.map(f => f.verdict), ['confirmed'])
    const offline = new Engine(db, { ...host, models: {} })
    const request = { op: 'apply' as const, contract, version: fixed.id, input: ticket }
    const response = offline.direct(agent, 'rerun', request)
    assert.deepEqual(offline.direct(agent, 'rerun', request), response)
    assert('output' in response.result)
    assert.equal(response.result.output, 'MOSS')
    const repaired = {
      hash: fixed.hash, proof: fixed.proof, regressions,
      successor: inherited.frames[0].result, direct: response.result.output,
    }

    const delivery = await engine.drive(engine.start(agent, 'Deliver the checked output', repaired.direct).id)
    assert.equal(delivery.status, 'approval')
    assert.equal(counts.deliveries, 0)
    const [intent] = engine.pending(delivery.id)
    assert.equal(intent.input, repaired.direct)
    engine.decideEffect(delivery.id, intent.digest!, true)
    const done = await engine.drive(delivery.id)
    assert.equal(done.frames[0].result, repaired.direct)
    engine = new Engine(db, host)
    await engine.drive(done.id)
    assert.deepEqual(counts, { calls: 6, checks: 3, deliveries: 1 })
    assert.equal(active()?.hash, fixed.hash)
    for (const run of [id, inherited.id, done.id]) {
      const report = engine.learning(run)
      assert.deepEqual([report.missing, report.unexpected], [[], []])
    }
    const pending = db.rows(
      "SELECT checker FROM review_job WHERE world=? AND agent=? AND state='pending' ORDER BY checker", world, agent,
    ).map(row => row.checker)
    return { reopens: db.reopens, summary: { before, correction, repaired, pending, counts } }
  } finally {
    db.close()
  }
}

const continuous = await scenario(false)
const restarted = await scenario(true)
assert.deepEqual(restarted.summary, continuous.summary)
if (process.argv.includes('--json')) {
  console.log(canonical({ schema: 'succession/1', continuous, restarted }))
} else {
  const { before, repaired, pending, counts } = continuous.summary
  console.log('Original output', JSON.stringify(before.output), 'disagreed with', JSON.stringify(before.example))
  console.log('The successor abstained. An independent check suspended', before.hash.slice(0, 12))
  console.log('Repair', repaired.hash.slice(0, 12), 'passed', repaired.proof.sealed, 'fresh sealed cases and the regression.')
  console.log('Successor output', repaired.successor, 'and model-free replay', repaired.direct)
  console.log(counts.calls, 'controller calls,', counts.checks, 'independent checks,', counts.deliveries, 'approved fake delivery.')
  console.log('Open checks', pending.join(', '))
  console.log('Same result after', restarted.reopens, 'SQLite reopens.')
}
