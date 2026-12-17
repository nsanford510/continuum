**The purpose of Continuum is to make intelligence cumulative.**

# Continuum handoff for the next agent

## Current boundary

Every committed turn records a learning decision, including when there is nothing new to keep. A candidate has no authority. With trusted fixtures configured, the engine runs bounded receipt reviews after commits and on restart. A model cannot grade itself. A procedure can compute exactly what its contract promises and still be wrong for the request.

Read the [roadmap](ROADMAP.md) for the experimental gates. For interface or infrastructure work, start with the [read-only timeline and mock response](docs/INTERFACE.md). Keep the host and its evidence store private.

Run these from the directory containing this file with Node.js 24.12 or newer. They use synthetic data, temporary stores and scripted providers.

```sh
node --test test/*.test.ts
node lab/audit.ts
node lab/replay.ts
node lab/demo.ts
node lab/turns.ts
node lab/succession.ts
node lab/quartz.ts
node lab/paired.ts
```

`turns.ts` leaves a discrepancy open. `succession.ts` adds an independent label, suspends the failing procedure and tries a repair against fresh cases and the old failure. `quartz.ts` runs public property and scope probes. `paired.ts` keeps the controller logic fixed and varies the evidence inherited across restarts. Run `npm ci` and `npm run check` for the separate TypeScript check.

## Where to start

- `src/engine.ts` owns frame reduction, permissions, leases and the save boundary. `src/learning.ts` owns event identities, novelty, review obligations and diagnostics. `src/store.ts` migrates the local learning tables to version 3 outside the portable history.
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

1. A selection conflict restricts the cited version in scope while the evidence is active. Paraphrase matching covers single properties in a small vocabulary with no extra input. Preserve the valid neighboring use and test withdrawal. See `test/negative-selection.test.ts`.
2. Keep sealed examples out of training, published experiments and model context. A receiver needs a fresh local execution exam. Test a failed selection exam leaves no promoted version. See `test/inheritance.test.ts`.
3. All stores are local plaintext. Withdrawal limits future use. Jobs, journals, old snapshots and exported capsules can retain content. Expiration does not erase bytes. Keep sensitive material out.
4. The next experiment should vary the reviewer evidence under matched controller policies and costs on privately generated tasks. Measure correct answers lost to abstention as well as avoided mistakes. Repeat with genuinely different models before claiming transfer across models. Preserve the original evidence and the archived 9/12 results.
