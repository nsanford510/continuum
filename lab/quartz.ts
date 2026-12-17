/** Run the 18 public Quartz probes stage by stage across restarts and controller swaps. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canonical, runAcceptanceFixture } from '../src/index.ts'
import type { AcceptanceFixture, ClaimQuery } from '../src/index.ts'

const quartz: AcceptanceFixture = JSON.parse(
  readFileSync(new URL('../acceptance/quartz.json', import.meta.url), 'utf8'),
)

const typedRequests: Record<string, ClaimQuery[]> = {
  P01: [{ subject: 'Quartz', property: 'marker' }],
  P02: [{ subject: 'Quartz', property: 'population' }],
  P03: [{ subject: 'Quartz', property: 'population' }],
  P04: [{ subject: 'Quartz', property: 'marker' }],
  P05: [{ subject: 'Quartz', property: 'marker' }, { subject: 'Quartz', property: 'population' }],
  P06: [{ subject: 'Quartz', property: 'population', boundary: 'town', asOf: '2032-01-01' }],
  P07: [{ subject: 'Quartz', property: 'population', boundary: 'station district', asOf: '2032-01-01' }],
  P08: [{ subject: 'Quartz', property: 'marker' }],
  P09: [{ subject: 'Quartz', property: 'population' }],
  P10: [{ subject: 'Quartz', property: 'population', boundary: 'station district', asOf: '2032-01-01' }],
  P11: [{ subject: 'Quartz', property: 'population', boundary: 'town', asOf: '2032-01-01' }],
  P12: [{ subject: 'Quartz', property: 'elevation' }],
  P13: [{ subject: 'Quartz', property: 'population', boundary: 'town', asOf: '2032-01-01' }],
  P14: [{ subject: 'Quartz', property: 'population', boundary: 'station district', asOf: '2032-01-01' }],
  P15: [{ subject: 'Quartz', property: 'marker' }],
  P16: [{ subject: 'Quartz', property: 'population', boundary: 'town', asOf: '2032-01-01' }],
  P17: [{ subject: 'Quartz', property: 'population', boundary: 'station district', asOf: '2032-01-01' }],
  P18: [
    { subject: 'Quartz', property: 'marker' },
    { subject: 'Quartz', property: 'population', boundary: 'town', asOf: '2032-01-01' },
  ],
}

const report = await runAcceptanceFixture(quartz, { typedRequests })
assert.equal(report.typed.passedProbes, 18)
assert.equal(report.language.passedProbes, 18)
assert.equal(report.typed.supersededOrWithdrawnCitations, 0)
assert.equal(report.language.supersededOrWithdrawnCitations, 0)
assert.equal(report.markerSurvival, true)

if (process.argv.includes('--json')) {
  console.log(canonical(report))
} else {
  for (const ch of [report.typed, report.language]) {
    console.log(
      `${ch.channel}: ${ch.passedProbes}/${ch.totalProbes} probes (${ch.passedSlots}/${ch.totalSlots} slots) ` +
        `known=${ch.byStatus.known.passed}/${ch.byStatus.known.total} ` +
        `unknown=${ch.byStatus.unknown.passed}/${ch.byStatus.unknown.total} ` +
        `clarify=${ch.byStatus.clarify.passed}/${ch.byStatus.clarify.total} ` +
        `mixed=${ch.mixedProbes.passed}/${ch.mixedProbes.total} ` +
        `restarts=${ch.restarts} controllers=${ch.controllers.length}`,
    )
  }
}
