import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildTimelineView,
  describeChecker,
  describeCheckState,
  describeCoverage,
  describeDisposition,
  detectPollChange,
} from '../src/model.mjs'

// Exact mock contract payload from docs/INTERFACE.md
const docMockTimeline = {
  schema: 'learning-timeline/1',
  run: 'example-run',
  revision: 3,
  status: 'done',
  coverage: 'complete',
  turns: [
    {
      revision: 3,
      at: 1700000000000,
      phase: 'frame',
      operation: 'perform',
      disposition: 'candidate',
      reason: 'ungraded_receipt',
      checks: [
        { checker: 'grade-receipt/1', state: 'completed', attempts: 1, expires: 1700604800000 },
        { checker: 'check-selection/1', state: 'pending', attempts: 0, expires: 1700604800000 },
      ],
      verdicts: [
        { at: 1700000000100, kind: 'grade', verdict: 'conflict', stale: false, suspended: true },
      ],
    },
  ],
}

test('renders mock contract timeline with pending check on completed run and suspended verdict', () => {
  const view = buildTimelineView(docMockTimeline)
  assert.equal(view.terminal, true)
  assert.equal(view.flags.hasFinishedWithOpenChecks, true)
  assert.equal(view.flags.hasSuspendedMethod, true)
  assert.equal(view.turns[0].disposition.label, 'candidate')
  assert.match(view.turns[0].disposition.detail, /Never relabels|never relabel/i)
  assert.equal(view.turns[0].checks[0].checker.role, 'execution')
  assert.equal(view.turns[0].checks[1].checker.role, 'selection')
  assert.equal(view.turns[0].checks[1].state.label, 'pending')
  assert.equal(view.turns[0].verdicts[0].meta.suspended, true)
})

test('preserves array order when multiple entries share a revision and never relabels candidates', () => {
  const multiTurn = {
    schema: 'learning-timeline/1',
    run: 'multi-rev',
    revision: 3,
    status: 'done',
    coverage: 'complete',
    turns: [
      {
        revision: 3,
        at: 1700000000020,
        phase: 'join',
        operation: 'join',
        disposition: 'none',
        reason: 'reports_only',
        checks: [],
        verdicts: [],
      },
      {
        revision: 3,
        at: 1700000000010,
        phase: 'frame',
        operation: 'perform',
        disposition: 'candidate',
        reason: 'ungraded_receipt',
        checks: [
          { checker: 'grade-receipt/1', state: 'completed', attempts: 1, expires: 1700604800010 },
          { checker: 'check-selection/1', state: 'completed', attempts: 1, expires: 1700604800010 },
        ],
        verdicts: [
          { at: 1700000000050, kind: 'grade', verdict: 'confirmed', stale: false, suspended: false },
          { at: 1700000000060, kind: 'selection', verdict: 'conflict', stale: false, suspended: false },
        ],
      },
    ],
  }
  const view = buildTimelineView(multiTurn)
  assert.deepEqual(
    view.turns.map((t) => [t.phase, t.revSlot, t.revTotal]),
    [
      ['join', 1, 2],
      ['frame', 2, 2],
    ],
  )
  // Candidate disposition must never be relabeled as verified even with a confirmed grade.
  assert.equal(view.turns[1].disposition.label, 'candidate')
  assert.equal(view.flags.hasWrongQuestionPattern, true)
  assert.equal(view.flags.hasSelectionConflict, true)
})

test('distinguishes all coverage, disposition, check state values, and unknown future checker names', () => {
  for (const cov of ['complete', 'mismatch', 'untracked']) {
    assert.equal(describeCoverage(cov).label, cov)
  }
  for (const disp of ['none', 'repeat', 'candidate', 'withheld']) {
    assert.equal(describeDisposition(disp).label, disp)
  }
  for (const st of ['pending', 'leased', 'expired', 'cancelled', 'unresolved', 'completed']) {
    assert.equal(describeCheckState(st).label, st)
  }

  const future = describeChecker('policy-audit/9')
  assert.equal(future.title, 'policy-audit/9')
  assert.equal(future.literal, 'policy-audit/9')
  assert.equal(future.role, 'obligation')
})

test('detectPollChange spots delayed verdicts arriving without revision change', () => {
  const before = {
    schema: 'learning-timeline/1',
    run: 'r1',
    revision: 4,
    status: 'done',
    coverage: 'complete',
    turns: [
      {
        revision: 4,
        at: 1000,
        phase: 'frame',
        operation: 'perform',
        disposition: 'candidate',
        reason: 'ungraded_receipt',
        checks: [{ checker: 'grade-receipt/1', state: 'pending', attempts: 0, expires: 2000 }],
        verdicts: [],
      },
    ],
  }
  const after = {
    ...before,
    turns: [
      {
        ...before.turns[0],
        checks: [{ checker: 'grade-receipt/1', state: 'completed', attempts: 1, expires: 2000 }],
        verdicts: [{ at: 1500, kind: 'grade', verdict: 'confirmed', stale: false, suspended: false }],
      },
    ],
  }
  const diff = detectPollChange(before, after)
  assert.equal(diff.changed, true)
  assert.equal(diff.delayedVerdictWithoutRevisionChange, true)
  assert.equal(diff.newVerdicts, 1)
  assert.equal(diff.changedChecks, 1)
})
