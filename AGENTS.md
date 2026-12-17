**The purpose of Continuum is to make intelligence cumulative.**

# Continuum handoff for the next agent

## Current boundary

Read the [implementation roadmap](ROADMAP.md) for the next deliverable and its acceptance tests. The engine can identify what happened, what is new within a scope, and which questions are still open. A candidate has no authority. No new check runs automatically. The existing host-controlled School and Practice APIs remain the only way to grade or promote procedures.

Run these from the directory containing this file with Node.js 24.12 or newer. They use synthetic data, temporary stores and scripted providers.

```sh
node --test test/*.test.ts
node lab/audit.ts
node lab/replay.ts
node lab/demo.ts
node lab/turns.ts
node lab/turns.ts --json
```

The last two commands each construct a new four-turn handoff. One procedure returns `" MOSS "`. A separate example returns `"MOSS"`. SQLite closes and a different scripted controller declines the answer. A host with no model reads five decisions and four outstanding checks. The extra decision records a tool observation. The original skill stays active. The example demonstrates a scripted comparison and durable review requests. Automatic correction remains work for the next milestone.

## Where to start

- `src/engine.ts` owns frame reduction, permissions, leases and the save boundary. `src/learning.ts` owns event identities, novelty, review obligations and diagnostics. `src/store.ts` creates schema version 1 outside the portable history.
- Read `engine.learning(runId)` or send `{"op":"learning","run":"<run-id>"}` to the privileged NDJSON host. The report schema is `learning-report/1`. Check both `missing` and `unexpected` before using a run. A mismatch calls for investigation. Never reconstruct a missing observation by executing an effect again.
- `events` records the observed operation, disposition, reason, scoped key and permitted references. Match `pending[].event` to `events[].key`. Each review pins a checker and a target. Receipt checks pin the skill version, with the exact receipt ID first in the event's `refs`. Other targets identify the cited version, proposal, note, effect or original event. The seven-day window limits active reuse. `expired` is a computed view. It leaves the underlying rows intact.
- An unresolved external write has a different recovery path. Check `engine.pending(runId)`. Only an independently confirmed outcome may go to `reconcile`. Administrative approval and dispatch carry no evidence about success.

## Engineering decisions and regression tests

| Decision | Reason | Check |
| --- | --- | --- |
| Derive expected slots from the journal transition and compare exact keys before and after inserts | A count misses wrong attribution. The step counter measures reservations and can have gaps. Old jobs start coverage at their first new revision. | `rollback`, `compatibility` |
| Return the executed branch from the reducer and reacquire the live frame after a savepoint | A failed proposal can replace its frame. Provider failure is an internal transport result that a model cannot impersonate. | `coverage` |
| Commit each frame, actual join, and effect observation with its job revision, in the existing transaction | Receipts, notes, review work and decisions must roll back together. SQL faults must propagate past action rejection. | `rollback`, `parallel` |
| Verify the lease on return and settle the timeout before aborting the callback | A stale provider previously could succeed if no one polled, or synchronously return a value from an abort listener. | `recovery`, `effects` |
| Use the same effect result slot for normal return and reconciliation, and a separate slot for uncertainty | The dispatch survives a failed result commit. A retry could repeat an external effect. | `effects` |
| Fingerprint exact content independently from event keys, including the question for answers and citations | Identical answers can address different properties. Repeated notes and proposals must not reset expiry or create extra attempts. Sibling frames see earlier successful references in their checkpoint. | `trust` |
| Split selection review from execution grading | A program can be right for its own contract while the controller chose the wrong contract. The archived replay recovered 12/12 operations when given the right choice, while the original name selector achieved 3/12. | `rollback`, `trust`, `lab/turns.ts` |
| Keep local references instead of automatic answer summaries | Recalling the model's own answer adds no evidence. Explicit notes remain provisional and limited to 512 UTF-8 bytes. Reject oversize notes to avoid changing the claim. | `coverage`, `trust` |
| Keep operational input separate from optional, host-labelled observations | Most goals are requests. A source-tagged correction must survive an acknowledgement without being counted again on subsequent turns. | `trust` |
| Withhold on policy failure or version mismatch and propagate restrictions through joins | A restricted report could otherwise enter another agent's context and portable receipt. A withheld frame cannot create notes, proposals or durable skill receipts. | `trust` |

Test names above map to `test/<name>.test.ts`. Run everything from the repository root. The v0.1.0 engine is preserved in Git history at `4f4410f`. Original design documents and checksum lists are under [docs/original](docs/original/). The archived synthetic trials remain in `evidence/`. Run `node results/verify.mjs` in a full clone to verify the supplied files and [reproduce the checks](results/README.md).

## Limits and next experiment

1. Implement milestone 2 with a pure fixture worker. Lease one pending job in scope, check outside the transaction, then revalidate scope, policy, target version, expiry and lease when applying a result. Start with the whitespace receipt. Verify the stale receiver cannot grade a replacement. Keep selection and computation verdicts independent. Test an interrupted worker and duplicate feedback before adding retries.
2. Establish the source lineage and withdrawal rules before admitting sensitive material. All current stores are local plaintext. The learning filter covers new learning material only. Jobs, journals, history, old snapshots, and exported capsules can still hold content. Expiration does not erase bytes. Host access to SQLite is privileged.
3. Build the typed applicability exam in milestone 3. The [Quartz fixture](acceptance/quartz.json) has 18 public probes in six stages. Keep expected answers and future mutations outside agent contexts. Compare typed lookup and language interpretation separately. Preserve the archived 9/12 result for each model.
4. Current coverage is limited to Engine-managed runs. Pure helpers and existing manual host APIs do not create turn events. New idempotent direct service and feedback entry points, background grading, full provenance, deletion, publication and cross-domain evaluation remain deferred. Exact fingerprints miss paraphrases. Review expiry and policy changes still need enforcement by any future worker. No benchmark of improved model capability has been run.
