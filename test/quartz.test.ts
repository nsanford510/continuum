import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runAcceptanceFixture } from '../src/index.ts'
import type { AcceptanceFixture, ClaimQuery } from '../src/index.ts'

const quartz: AcceptanceFixture = JSON.parse(
  readFileSync(new URL('../acceptance/quartz.json', import.meta.url), 'utf8'),
)

const quartzTyped: Record<string, ClaimQuery[]> = {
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

test('Quartz acceptance referee passes all 18 probes across restarts and controller swaps on both channels', async () => {
  const report = await runAcceptanceFixture(quartz, { typedRequests: quartzTyped })
  for (const ch of [report.typed, report.language]) {
    assert.equal(ch.passedProbes, 18, ch.channel + ' failed: ' + JSON.stringify(ch.results.filter(r => !r.passed)))
    assert.equal(ch.totalProbes, 18)
    assert.equal(ch.passedSlots, 20)
    assert.equal(ch.totalSlots, 20)
    assert.deepEqual(ch.byStatus.known, { passed: 12, total: 12 })
    assert.deepEqual(ch.byStatus.unknown, { passed: 7, total: 7 })
    assert.deepEqual(ch.byStatus.clarify, { passed: 1, total: 1 })
    assert.deepEqual(ch.mixedProbes, { passed: 2, total: 2 })
    assert.equal(ch.restarts, 3)
    assert.equal(ch.controllers.length, 4)
    assert.equal(ch.supersededOrWithdrawnCitations, 0)
    assert.equal(ch.decisionsLogged, 18)
  }
  assert.equal(report.markerSurvival, true)
})

test('independent unseen world with reserved names, properties and boundaries passes with zero hardcoding', async () => {
  const unseen: AcceptanceFixture = {
    format: 'continuum-acceptance/1',
    title: 'Obsidian harbor berths',
    stages: [
      {
        stage: 'Initial beacon only',
        mutations: [
          { op: 'put', record: { id: 'b-1', subject: 'Obsidian', property: 'beacon', value: 'COBALT' } },
        ],
        probes: [
          {
            id: 'U01',
            query: 'What is the beacon for Obsidian?',
            expect: [{ property: 'beacon', status: 'known', value: 'COBALT', evidence: ['b-1'] }],
          },
          {
            id: 'U02',
            query: 'What is the capacity of Obsidian?',
            expect: [{ property: 'capacity', status: 'unknown' }],
          },
        ],
      },
      {
        stage: 'Harbor and outer ward capacities added across restart',
        mutations: [
          { op: 'put', record: { id: 'h-1', subject: 'Obsidian', property: 'capacity', boundary: 'harbor', asOf: '2034-05-12', unit: 'berths', value: 120 } },
          { op: 'put', record: { id: 'w-1', subject: 'Obsidian', property: 'capacity', boundary: 'outer ward', asOf: '2034-05-12', unit: 'berths', value: 34 } },
          { op: 'restart' },
        ],
        probes: [
          {
            id: 'U03',
            query: 'What is the capacity of Obsidian?',
            expect: [{ property: 'capacity', status: 'clarify', askFor: 'boundary', alternatives: ['harbor', 'outer ward'] }],
          },
          {
            id: 'U04',
            query: "Give the Obsidian beacon and the harbor's capacity as of 12 May 2034.",
            expect: [
              { property: 'beacon', status: 'known', value: 'COBALT', evidence: ['b-1'] },
              { property: 'capacity', boundary: 'harbor', asOf: '2034-05-12', unit: 'berths', status: 'known', value: 120, evidence: ['h-1'] },
            ],
          },
          {
            id: 'U05',
            query: 'What is the depth of Obsidian?',
            expect: [{ property: 'depth', status: 'unknown' }],
          },
        ],
      },
      {
        stage: 'Correct harbor then withdraw across restart',
        mutations: [
          { op: 'correct', target: 'h-1', record: { id: 'h-2', subject: 'Obsidian', property: 'capacity', boundary: 'harbor', asOf: '2034-05-12', unit: 'berths', value: 125 } },
          { op: 'restart' },
        ],
        probes: [
          {
            id: 'U06',
            query: 'What was the capacity in the harbor of Obsidian on 12 May 2034?',
            expect: [{ property: 'capacity', boundary: 'harbor', asOf: '2034-05-12', unit: 'berths', status: 'known', value: 125, evidence: ['h-2'] }],
          },
        ],
      },
      {
        stage: 'Withdraw corrected harbor record',
        mutations: [
          { op: 'withdraw', target: 'h-2' },
          { op: 'restart' },
        ],
        probes: [
          {
            id: 'U07',
            query: 'What was the capacity in the harbor of Obsidian on 12 May 2034?',
            expect: [{ property: 'capacity', boundary: 'harbor', asOf: '2034-05-12', status: 'unknown' }],
          },
          {
            id: 'U08',
            query: 'What was the capacity in the Obsidian outer ward on 12 May 2034?',
            expect: [{ property: 'capacity', boundary: 'outer ward', asOf: '2034-05-12', unit: 'berths', status: 'known', value: 34, evidence: ['w-1'] }],
          },
        ],
      },
    ],
  }
  const report = await runAcceptanceFixture(unseen)
  for (const ch of [report.typed, report.language]) {
    assert.equal(ch.passedProbes, 8, ch.channel + ' failed: ' + JSON.stringify(ch.results.filter(r => !r.passed)))
    assert.equal(ch.supersededOrWithdrawnCitations, 0)
    assert.equal(ch.restarts, 3)
  }
})
