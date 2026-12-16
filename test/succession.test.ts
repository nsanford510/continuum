import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'

test('a delayed grade repairs the inherited method with identical results across SQLite reopens', () => {
  const output = execFileSync(process.execPath, ['lab/succession.ts', '--json'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', windowsHide: true, timeout: 30000,
  })
  const { continuous, restarted } = JSON.parse(output)
  assert.equal(continuous.reopens, 0)
  assert(restarted.reopens > 7) // More than the seven labelled examples alone.
  assert.deepEqual(restarted.summary, continuous.summary)
  const { before, correction, repaired, pending, counts } = restarted.summary
  assert.equal(before.output, ' MOSS ')
  assert.equal(before.example, 'MOSS')
  assert.equal(before.status, 'abstained')
  assert.deepEqual(correction, { verdict: 'conflict', active: null })
  assert.notEqual(before.hash, repaired.hash)
  assert.equal(repaired.proof.sealed, 2)
  assert.deepEqual(repaired.regressions, [{ input: 'east| moss ', expected: 'MOSS' }])
  assert.equal(repaired.successor, 'AMBER')
  assert.equal(repaired.direct, 'MOSS')
  assert.deepEqual(counts, { calls: 6, checks: 3, deliveries: 1 })
  assert(pending.includes('check-selection/1'))
  assert(!pending.includes('grade-receipt/1'))
})
