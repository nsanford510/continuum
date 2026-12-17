const COVERAGE_META = {
  complete: {
    label: 'complete',
    title: 'Tracked transitions complete',
    tone: 'ok',
    detail: 'All tracked journal transitions match recorded learning events. A complete run can still contain errors or open checks.',
  },
  mismatch: {
    label: 'mismatch',
    title: 'Accounting mismatch',
    tone: 'danger',
    detail: 'Tracked journal transitions do not match recorded learning events. Investigate before relying on this run.',
  },
  untracked: {
    label: 'untracked',
    title: 'Legacy untracked run',
    tone: 'muted',
    detail: 'Created before learning transition tracking started. No tracked transitions are covered here.',
  },
}

const DISPOSITION_META = {
  candidate: {
    label: 'candidate',
    title: 'Candidate stored at commit',
    tone: 'candidate',
    detail: 'Unverified at commit time. Later verdicts never relabel this commit decision as verified.',
  },
  repeat: {
    label: 'repeat',
    title: 'Repeat witness',
    tone: 'repeat',
    detail: 'Matched an existing candidate within the active window without creating another review or extending expiry.',
  },
  none: {
    label: 'none',
    title: 'No candidate created',
    tone: 'neutral',
    detail: 'Committed without storing a new learning candidate.',
  },
  withheld: {
    label: 'withheld',
    title: 'Withheld at commit',
    tone: 'warn',
    detail: 'Retention policy denied storage; provisional notes, proposals, and durable receipts were suppressed.',
  },
}

const CHECK_STATE_META = {
  pending: {
    label: 'pending',
    title: 'Pending',
    tone: 'open',
    detail: 'Open obligation waiting for an independent checker.',
  },
  leased: {
    label: 'leased',
    title: 'Leased',
    tone: 'active',
    detail: 'Currently claimed by a review worker under an active lease.',
  },
  expired: {
    label: 'expired',
    title: 'Expired',
    tone: 'muted',
    detail: 'The seven-day candidate window elapsed before an independent verdict arrived.',
  },
  cancelled: {
    label: 'cancelled',
    title: 'Cancelled',
    tone: 'warn',
    detail: 'Closed without grading (for example, source withdrawal or policy change).',
  },
  unresolved: {
    label: 'unresolved',
    title: 'Unresolved',
    tone: 'danger',
    detail: 'Checker failed across bounded attempts; requires host inspection.',
  },
  completed: {
    label: 'completed',
    title: 'Completed',
    tone: 'done',
    detail: 'Independent check finished; inspect the verdict panel for the outcome.',
  },
}

const OPEN_OBLIGATION_HINTS = {
  'verify-claim/1': 'Open obligation — answer or provisional note claim awaiting independent verification.',
  'test-program/1': 'Open obligation — proposed procedure awaiting separate host evaluation.',
  'verify-input/1': 'Open obligation — host-tagged submission awaiting verification.',
  'verify-tool/1': 'Open obligation — tool observation awaiting independent verification.',
}

export function describeCoverage(coverage) {
  return COVERAGE_META[coverage] ?? {
    label: String(coverage),
    title: String(coverage),
    tone: 'muted',
    detail: 'Unknown coverage status.',
  }
}

export function describeDisposition(disposition) {
  return DISPOSITION_META[disposition] ?? {
    label: String(disposition),
    title: String(disposition),
    tone: 'neutral',
    detail: 'Commit-time learning disposition.',
  }
}

export function describeChecker(checker) {
  if (checker === 'grade-receipt/1') {
    return {
      title: 'Execution check',
      literal: 'grade-receipt/1',
      question: 'Asks whether the method executed correctly.',
      role: 'execution',
    }
  }
  if (checker === 'check-selection/1') {
    return {
      title: 'Selection check',
      literal: 'check-selection/1',
      question: 'Asks whether the method or fact applied here.',
      role: 'selection',
    }
  }
  return {
    title: String(checker),
    literal: String(checker),
    question: OPEN_OBLIGATION_HINTS[checker] ?? 'Open obligation — awaiting independent check.',
    role: 'obligation',
  }
}

export function describeCheckState(state) {
  return CHECK_STATE_META[state] ?? {
    label: String(state),
    title: String(state),
    tone: 'muted',
    detail: 'Unrecognized check state.',
  }
}

export function describeVerdict(v) {
  const flags = []
  if (v.stale === true) flags.push('Stale (refers to an older version)')
  if (v.suspended === true) flags.push('Suspended (no passing replacement at grading time)')
  let tone = 'neutral'
  if (v.verdict === 'confirmed' || v.verdict === 'accepted') tone = 'ok'
  else if (v.verdict === 'conflict') tone = 'danger'
  else if (v.verdict === 'repeat') tone = 'repeat'
  return {
    kind: String(v.kind),
    verdict: String(v.verdict),
    tone,
    stale: v.stale === true,
    suspended: v.suspended === true,
    flags,
  }
}

export function formatUnixMs(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    return { iso: 'unknown', local: 'unknown', unixMs: String(ms) }
  }
  const d = new Date(ms)
  return {
    iso: d.toISOString(),
    local: d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    unixMs: `${ms} ms`,
  }
}

export function isTerminalRunStatus(status) {
  return status === 'done' || status === 'abstained' || status === 'stopped'
}

export function buildTimelineView(timeline) {
  const turns = Array.isArray(timeline?.turns) ? timeline.turns : []
  const revisionCounts = new Map()
  for (const t of turns) {
    revisionCounts.set(t.revision, (revisionCounts.get(t.revision) ?? 0) + 1)
  }
  const revisionSeen = new Map()

  let openChecks = 0
  let unresolvedOrExpired = 0
  let hasSuspendedMethod = false
  let hasStaleVerdict = false
  let hasGradeConfirmed = false
  let hasSelectionConflict = false
  let hasSelectionPending = false

  // Preserve the exact array order returned by learning-timeline/1.
  const orderedTurns = turns.map((turn, index) => {
    const revTotal = revisionCounts.get(turn.revision) ?? 1
    const revSlot = (revisionSeen.get(turn.revision) ?? 0) + 1
    revisionSeen.set(turn.revision, revSlot)

    const checks = Array.isArray(turn.checks) ? turn.checks : []
    const verdicts = Array.isArray(turn.verdicts) ? turn.verdicts : []

    for (const c of checks) {
      if (c.state === 'pending' || c.state === 'leased') openChecks++
      if (c.state === 'unresolved' || c.state === 'expired' || c.state === 'cancelled') unresolvedOrExpired++
      if (c.checker === 'check-selection/1' && (c.state === 'pending' || c.state === 'leased')) {
        hasSelectionPending = true
      }
    }
    for (const v of verdicts) {
      if (v.suspended) hasSuspendedMethod = true
      if (v.stale) hasStaleVerdict = true
      if (v.kind === 'grade' && v.verdict === 'confirmed') hasGradeConfirmed = true
      if (v.kind === 'selection' && v.verdict === 'conflict') hasSelectionConflict = true
    }

    return {
      index,
      revision: turn.revision,
      revSlot,
      revTotal,
      at: turn.at,
      phase: turn.phase,
      operation: turn.operation,
      disposition: describeDisposition(turn.disposition),
      reason: turn.reason,
      checks: checks.map((c) => ({
        raw: c,
        checker: describeChecker(c.checker),
        state: describeCheckState(c.state),
        attempts: c.attempts,
        expires: c.expires,
      })),
      verdicts: verdicts.map((v) => ({
        raw: v,
        at: v.at,
        meta: describeVerdict(v),
      })),
    }
  })

  return {
    schema: timeline.schema,
    run: timeline.run,
    revision: timeline.revision,
    status: timeline.status,
    terminal: isTerminalRunStatus(timeline.status),
    coverage: describeCoverage(timeline.coverage),
    turns: orderedTurns,
    flags: {
      openChecks,
      unresolvedOrExpired,
      hasFinishedWithOpenChecks: isTerminalRunStatus(timeline.status) && openChecks > 0,
      hasSuspendedMethod,
      hasStaleVerdict,
      hasWrongQuestionPattern: hasSelectionConflict || (hasGradeConfirmed && hasSelectionPending),
      hasSelectionConflict,
    },
  }
}

export function timelineFingerprint(timeline) {
  if (!timeline) return ''
  return JSON.stringify({
    run: timeline.run,
    revision: timeline.revision,
    status: timeline.status,
    coverage: timeline.coverage,
    turns: timeline.turns,
  })
}

export function detectPollChange(prev, next) {
  if (!prev || !next || prev.run !== next.run) {
    return { changed: false, delayedVerdictWithoutRevisionChange: false, newVerdicts: 0, changedChecks: 0 }
  }
  if (timelineFingerprint(prev) === timelineFingerprint(next)) {
    return { changed: false, delayedVerdictWithoutRevisionChange: false, newVerdicts: 0, changedChecks: 0 }
  }
  const prevVerdicts = prev.turns.reduce((acc, t) => acc + (t.verdicts?.length ?? 0), 0)
  const nextVerdicts = next.turns.reduce((acc, t) => acc + (t.verdicts?.length ?? 0), 0)
  const prevChecks = prev.turns.flatMap((t) => (t.checks ?? []).map((c) => `${c.checker}:${c.state}:${c.attempts}`))
  const nextChecks = next.turns.flatMap((t) => (t.checks ?? []).map((c) => `${c.checker}:${c.state}:${c.attempts}`))
  let changedChecks = Math.abs(nextChecks.length - prevChecks.length)
  for (let i = 0; i < Math.min(prevChecks.length, nextChecks.length); i++) {
    if (prevChecks[i] !== nextChecks[i]) changedChecks++
  }
  const newVerdicts = Math.max(0, nextVerdicts - prevVerdicts)
  return {
    changed: true,
    delayedVerdictWithoutRevisionChange: prev.revision === next.revision && (newVerdicts > 0 || changedChecks > 0),
    newVerdicts,
    changedChecks,
  }
}
