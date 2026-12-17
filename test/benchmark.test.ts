import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  boundaryPopulationOrigin,
  evaluateIntervention,
  publishIntervention,
  runCumulativeTransferStudy,
  testAnalogyTransfer,
} from '../src/index.ts'

test('boundary intervention transfers to library membership yet rejects library visits shortcut', () => {
  const origin = boundaryPopulationOrigin()
  assert.equal(origin.originWitness.passed, true)
  assert.equal(origin.originWitness.deltaA, 1)
  assert.equal(origin.originWitness.deltaB, 0)

  type LibraryState = { membersA: Set<string>; membersB: Set<string>; visitsA: number; visitsB: number }

  // 1. Target domain counting unique registered members -> witness delta is (+1, 0) -> adopted!
  const membership = testAnalogyTransfer<LibraryState>(
    origin,
    {
      targetDomain: 'library-membership',
      description: 'Count registered library members per branch',
      keywords: ['count', 'members', 'branch', 'inside'],
      mapping: { item: 'borrower', scopeA: 'branchA_members', scopeB: 'branchB_members' },
      constructWitness: () => ({
        base: { membersA: new Set(['b1']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
        intervened: { membersA: new Set(['b1', 'b2']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
        evalScopeA: (s) => s.membersA.size,
        evalScopeB: (s) => s.membersB.size,
        witnessSummary: { addedBorrower: 'b2', visits: 0 },
      }),
    },
    { membersA: ['b1'], membersB: ['b1'], visits: [] },
  )
  assert.equal(membership.adopted, true)
  assert.equal(membership.witness.deltaA, 1)
  assert.equal(membership.witness.deltaB, 0)

  // 2. Target domain counting visits -> adding member with 0 visits yields delta (0, 0) -> rejected!
  // Notice lexical words and input shape BOTH falsely matched, while intervention caught the mismatch.
  const visits = testAnalogyTransfer<LibraryState>(
    origin,
    {
      targetDomain: 'library-visits',
      description: 'Count library visits for registered branch members',
      keywords: ['count', 'members', 'branch', 'inside'],
      mapping: { item: 'borrower', scopeA: 'branchA_visits', scopeB: 'branchB_visits' },
      constructWitness: () => ({
        base: { membersA: new Set(['b1']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
        intervened: { membersA: new Set(['b1', 'b2']), membersB: new Set(['b1']), visitsA: 1, visitsB: 1 },
        evalScopeA: (s) => s.visitsA,
        evalScopeB: (s) => s.visitsB,
        witnessSummary: { addedBorrower: 'b2', visits: 0 },
      }),
    },
    { membersA: ['b1'], membersB: ['b1'], visits: [] },
  )
  assert.equal(visits.retrievalComparison.byWords, true)
  assert.equal(visits.retrievalComparison.byShape, true)
  assert.equal(visits.retrievalComparison.byIntervention, false)
  assert.equal(visits.adopted, false)

  // 3. Time-family intervention also works cleanly.
  const timeSpec = {
    id: 'effective-date-cutoff/1',
    family: 'time' as const,
    description: 'Adding a dated record after T_early and before T_late changes only the later snapshot',
    roles: { item: 'census', scopeA: 'after_cutoff', scopeB: 'before_cutoff' },
    expectedDelta: { scopeA: 1, scopeB: 0 },
  }
  const timeWitness = evaluateIntervention(timeSpec, {
    base: ['2031-01-01'],
    intervened: ['2031-01-01', '2032-06-01'],
    evalScopeA: (dates) => dates.filter((d) => d <= '2033-01-01').length,
    evalScopeB: (dates) => dates.filter((d) => d <= '2032-01-01').length,
    witnessSummary: { addedDate: '2032-06-01' },
  })
  assert.equal(timeWitness.passed, true)
  const pubTime = publishIntervention(
    timeSpec,
    'temporal-snapshots',
    {
      base: ['2031-01-01'],
      intervened: ['2031-01-01', '2032-06-01'],
      evalScopeA: (dates: unknown) => (dates as string[]).filter((d) => d <= '2033-01-01').length,
      evalScopeB: (dates: unknown) => (dates as string[]).filter((d) => d <= '2032-01-01').length,
      witnessSummary: { addedDate: '2032-06-01' },
    },
    ['date', 'snapshot'],
    ['2031-01-01'],
  )
  assert.equal(pubTime.originWitness.passed, true)
})

test('five-world scenarios reproduce expected differences without claiming a controlled gain', async () => {
  const study = await runCumulativeTransferStudy()
  assert.equal(study.schema, 'continuum-benchmark/1')
  assert.equal(study.design, 'scripted-scenarios')
  assert.equal(study.scenarioChecksPassed, true)
  assert.equal(study.capabilityClaimValidated, false)

  for (const report of [study.primary, study.replication]) {
    assert.equal(report.seeds.length, 5)
    assert.equal(report.integrityValid, true)
    assert.deepEqual(report.scenarioChecks, { capability: true, efficiency: true })
    assert.equal(report.capabilityGainClaimed, false)
    assert.equal(report.efficiencyGainClaimed, false)

    const { cold, transcript, reviewed, without_counterexamples, oracle_routing } = report.byArm
    assert(reviewed.usefulCoverage.rate > cold.usefulCoverage.rate)
    assert(reviewed.usefulCoverage.rate > transcript.usefulCoverage.rate)
    assert(reviewed.unsupportedAnswers.rate <= cold.unsupportedAnswers.rate)
    assert(reviewed.unsupportedAnswers.rate <= transcript.unsupportedAnswers.rate)
    assert.equal(reviewed.unsupportedAnswers.answeredAsKnown, 0)
    assert.equal(reviewed.recurrence.repeatedFailures, 0)
    assert(without_counterexamples.recurrence.repeatedFailures > 0)
    assert(without_counterexamples.harmfulReuse.count > 0)
    assert(oracle_routing.usefulCoverage.rate >= reviewed.usefulCoverage.rate)
    assert(report.pairedDifferences.reviewedMinusCold.callsSaved > 0)
    assert(report.pairedDifferences.reviewedMinusTranscript.callsSaved > 0)
  }
})
