import type { LearningReport } from './learning.ts'

// Browser-facing projection. Do not spread internal objects here. Host-only fields include
// evidence refs, caller-provided source IDs, effect IDs, and potentially sensitive text.
export function projectTimeline(report: LearningReport, agent: string, status: string) {
  const turns = report.events
    .filter((e) => e.agent === agent)
    .map((e) => ({
      revision: e.rev,
      at: e.observedAt,
      phase: e.phase,
      operation: e.outcome,
      disposition: e.disposition,
      reason: e.reason,
      checks: report.reviews
        .filter((r) => r.event === e.key)
        .map((r) => ({
          checker: r.checker,
          state: r.state,
          attempts: r.attempts,
          expires: r.expires,
        })),
      verdicts: report.feedback
        .filter((f) => f.event === e.key)
        .map((f) => ({
          at: f.observedAt,
          kind: f.kind,
          verdict: f.verdict,
          stale: f.stale,
          suspended: f.kind === 'grade' && f.verdict === 'conflict' && f.settled === null,
        })),
    }))
  const coverage: 'complete' | 'mismatch' | 'untracked' =
    report.firstRevision === null
      ? 'untracked'
      : report.missing.length || report.unexpected.length
        ? 'mismatch'
        : 'complete'
  return {
    schema: 'learning-timeline/1' as const,
    run: report.run,
    revision: report.revision,
    status,
    coverage,
    turns,
  }
}
export type LearningTimeline = ReturnType<typeof projectTimeline>
