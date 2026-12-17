/** Milestone 5 cumulative transfer study & cross-domain intervention witness comparison. */
import assert from 'node:assert/strict'
import {
  boundaryPopulationOrigin,
  canonical,
  runCumulativeTransferStudy,
  testAnalogyTransfer,
} from '../src/index.ts'

const origin = boundaryPopulationOrigin()
type LibraryState = { membersA: Set<string>; membersB: Set<string>; visitsA: number; visitsB: number }

const membershipAnalogy = testAnalogyTransfer<LibraryState>(
  origin,
  {
    targetDomain: 'library-membership',
    description: 'Count unique borrowers registered inside branchA vs branchB membership sets',
    keywords: ['count', 'members', 'branch', 'inside'],
    mapping: { item: 'borrower', scopeA: 'branchA_members', scopeB: 'branchB_members' },
    constructWitness: () => ({
      base: { membersA: new Set(['b1']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
      intervened: { membersA: new Set(['b1', 'b2']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
      evalScopeA: (s) => s.membersA.size,
      evalScopeB: (s) => s.membersB.size,
      witnessSummary: { addedBorrower: 'b2', branchA: true, branchB: false, visits: 0 },
    }),
  },
  { membersA: ['b1'], membersB: ['b1'], visits: [] },
)

const visitsAnalogy = testAnalogyTransfer<LibraryState>(
  origin,
  {
    targetDomain: 'library-visits',
    description: 'Count visits inside branchA vs branchB for registered library borrowers',
    keywords: ['count', 'members', 'branch', 'inside'],
    mapping: { item: 'borrower', scopeA: 'branchA_visits', scopeB: 'branchB_visits' },
    constructWitness: () => ({
      base: { membersA: new Set(['b1']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
      intervened: { membersA: new Set(['b1', 'b2']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
      evalScopeA: (s) => s.visitsA,
      evalScopeB: (s) => s.visitsB,
      witnessSummary: { addedBorrower: 'b2', branchA: true, branchB: false, visits: 0 },
    }),
  },
  { membersA: ['b1'], membersB: ['b1'], visits: [] },
)

assert.equal(membershipAnalogy.adopted, true)
assert.equal(visitsAnalogy.adopted, false)

const study = await runCumulativeTransferStudy()
assert.equal(study.scenarioChecksPassed, true)

if (process.argv.includes('--json')) {
  console.log(canonical({ study, analogies: { membershipAnalogy, visitsAnalogy } }))
} else {
  console.log('Scripted scenarios use different controllers. Scores do not establish a capability gain.')
  for (const rep of [study.primary, study.replication]) {
    console.log(`Family ${rep.family} (seeds=${rep.seeds.join(',')}, integrity=${rep.integrityValid})`)
    for (const arm of ['cold', 'transcript', 'without_counterexamples', 'reviewed', 'oracle_routing'] as const) {
      const m = rep.byArm[arm]
      console.log(
        `  ${arm.padEnd(23)} coverage=${m.usefulCoverage.correct}/${m.usefulCoverage.total} (${(m.usefulCoverage.rate * 100).toFixed(1)}%) ` +
          `unsup=${m.unsupportedAnswers.answeredAsKnown}/${m.unsupportedAnswers.total} ` +
          `recur=${m.recurrence.repeatedFailures}/${m.recurrence.totalRetested} ` +
          `calls=${m.resources.calls} caution=${m.costOfCaution.per100.toFixed(1)}/100 harmful=${m.harmfulReuse.count}`,
      )
    }
  }
  console.log(
    `Analogy transfer: membership=${membershipAnalogy.adopted} (words=${membershipAnalogy.retrievalComparison.byWords}, shape=${membershipAnalogy.retrievalComparison.byShape}) | ` +
      `visits=${visitsAnalogy.adopted} (words=${visitsAnalogy.retrievalComparison.byWords}, shape=${visitsAnalogy.retrievalComparison.byShape})`,
  )
}
