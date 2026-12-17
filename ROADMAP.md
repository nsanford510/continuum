# Continuum roadmap and implementation plan

**What can the next agent do after the model that discovered the solution is gone?**

Continuum should make useful discoveries survive their authors. A model explores a problem. The runtime preserves a permitted observation, tests the proposed solution, and turns successful work into a capability another agent can inspect and run. When a capability fails, its successor should inherit the smallest experiment that explains why.

Every committed turn must ask what changed. An honest answer can be *nothing*, *already seen*, *private*, or *still unknown*. The engine should spend no extra model call to reach that decision. Over many model replacements we want the stock of **independently reproducible capabilities** to grow. A correction or withdrawal must be able to reduce what the agent can do today.

## The handoff demonstration

Give an agent five labelled examples of uppercasing the last field of a ticket. All five lack surrounding spaces. Its procedure appears to work. Then it sees `"east| moss "`.

| Moment | What the runtime should do | Proof |
| --- | --- | --- |
| The program returns `" MOSS "` | Save the receipt, the chosen version and a separate question about selection | The answer alone earns no support |
| An example suggests `"MOSS"` | Preserve the disagreement and let a successor decline the uncertain result | Reopen SQLite with the first controller gone |
| The contract owner's fixture independently confirms `"MOSS"` | Grade the original receipt once, suspend the failing version and retain this regression | A replayed label has no effect, and the next request cannot use the failed version |
| Fresh examples arrive | Compare a preserving program with a trimming program, then test the repair against fresh sealed cases and old failures | No program sees its final exam or supplies its own expected answer |
| A different controller inherits the result | Execute the repaired method without generation when the request is unambiguous | Return `"MOSS"` for the last field, decline the same method for a first-field request |

[Turn accounting](lab/turns.ts) reaches the second row using a scripted comparison. [Succession](lab/succession.ts) follows the correction through suspension, repair and replay. The separate [inheritance tests](test/inheritance.test.ts) check that a controller cannot force a near miss through a qualified method.

## Runtime contract

```mermaid
flowchart TD
  A[Scoped task or resumed job] --> B{Eligible verified procedure?}
  B -->|Exact match| C[Run the pinned version]
  B -->|Unclear| D[Ask, delegate, explore or abstain]
  C --> E[Commit outcome and learning decision together]
  D --> E
  E --> F[Reply or checkpoint]
  E -->|Permitted new candidate| G[Durable pending check]
  G --> H{Independent evidence available?}
  H -->|Missing| I[Keep unresolved or expire]
  H -->|Pass| J[Publish a scoped version with tests and limits]
  H -->|Counterexample| K[Suspend the failing path and preserve the witness]
  K -->|Budget and fresh evidence| G
  J --> B
```

- **The runtime owns authority.** The host sets scopes, budgets, tools and approvals. Models may propose improvements to strategies, workflows, prompts and programs. They cannot edit the running kernel, grant capabilities, raise budgets or grade themselves.
- **Keep different kinds of memory distinct.** Resume work from checkpoints. Resolve facts by property, source, time and scope. Store procedures with executable tests. Keep preferences contextual, hypotheses tentative and forecasts open until their outcome arrives. Record disagreements and failures alongside successes.
- **Protect the commit boundary.** Reservations and abandoned replies teach nothing. A tool request, approval, dispatch, uncertainty and final result have different meanings. An ambiguous effect waits for reconciliation. Learning never causes a second dispatch.
- **Give agents usable interfaces.** Keep the TypeScript API and versioned JSON messages primary. Expose a bounded view of eligible skills, evidence, costs, limits, failure cases and unanswered questions. Keep private histories, sealed labels and privileged diagnostics out of model context.

## Milestones and release gates

Each checked item names an existing result. Each open item is a proposed change. Advance when its tests pass. Keep a failed experiment visible if it changes the plan.

### M0 and M1 · Preserve the experiment and account for each turn

- [x] Preserve the supplied engine in [Git history](https://github.com/nsanford510/continuum/commit/4f4410f1b6f96104c1e45837827fd977e5f7a402), along with the [original evidence](evidence/) and [design](docs/original/Continuum-Blueprint.md).
- [x] Have [Engine](src/engine.ts) emit the actual outcome for each frame, join and delayed tool observation. Commit the scoped decision, candidate links and review obligations atomically. Separate event identity from novelty in [learning.ts](src/learning.ts).
- [x] Exercise rollback, cancellation, expired leases, duplicate reports, withheld material and replacement controllers. Inspect the result through `learning-report/1` without a model.

**Evidence.** The [verification record](results/README.md) covers 70 passing tests, including the original 33. The archived receiver achieved 11/12 exact fact lookups and 12/12 procedures when given the correct operation. Choosing by name succeeded on 3/12. Both models scored 9/12 on the same fresh mixed questions. These are small historical trials. They justify testing selection separately and establish no general improvement.

### M2 · Close the feedback loop

Implemented across [feedback.ts](src/feedback.ts), [review.ts](src/review.ts), [direct.ts](src/direct.ts), [lineage.ts](src/lineage.ts), [learn.ts](src/learn.ts), [practice.ts](src/practice.ts), and [engine.ts](src/engine.ts), and verified by `test/feedback.test.ts`, `test/review.test.ts`, `test/direct.test.ts`, `test/withdrawal.test.ts`, `test/succession.test.ts`, and `node lab/succession.ts` (identical outcomes across 52 SQLite reopens).

| Change | Implementation | Acceptance test |
| --- | --- | --- |
| **2.1 Replay one trusted correction** | In [test/feedback.test.ts](test/feedback.test.ts) start with the ticket discrepancy above. Host-only fixture adapter in [src/feedback.ts](src/feedback.ts). Bind each label to world, agent, source namespace, external event ID, contract, original receipt and target version. | The same ID and content apply once. Conflicting reuse fails. A stale label follows the old receipt. A replacement version is suspended only if it independently fails the same valid case. |
| **2.2 Finish work after interruption** | Scoped leases, due times, attempts and one committed verdict per obligation in [src/store.ts](src/store.ts). In [src/review.ts](src/review.ts) claim one job, run a bounded pure checker outside SQLite, then revalidate the lease, policy, expiry, source and version atomically. | Verified in [test/review.test.ts](test/review.test.ts): stop after claim, during the check and before saving. A new worker completes once. A stale worker cannot publish. Up to three transient attempts, zero paid calls and an explicit unresolved state. |
| **2.3 Make improvement automatic** | Local runner services due work after commits and on restart. [School](src/learn.ts) and [Practice](src/practice.ts) consume validated results without grading twice, retest old failures before restoring an ancestor, and trigger bounded synthesis only when new independent labels make a test possible. | Verified in [lab/succession.ts](lab/succession.ts) and [test/feedback.test.ts](test/feedback.test.ts): full ticket scenario runs across 52 SQLite reopens. Disagreement stays open without trusted labels. Failed repair leaves the slot empty unless an ancestor passes. |
| **2.4 Cover model-free work** | Host entry point in [src/direct.ts](src/direct.ts) for direct lookup and execution with a stable operation ID. Pure helpers stay side-effect free. Records served version, receipt and review outcome. | Verified in [test/direct.test.ts](test/direct.test.ts): zero model calls, idempotent retries, conflict failure on changed content. |
| **2.5 Make withdrawal enforceable** | Source roots, reverse dependencies and active review invalidation in [src/lineage.ts](src/lineage.ts). Blocks use immediately on withdrawal and invalidates dependent reviews before cleanup. | Verified in [test/withdrawal.test.ts](test/withdrawal.test.ts): withdraw during review blocks stale worker, snapshot restore stays blocked, independent scope survives, remaining retained surfaces reported. |

### M3 · Learn when a capability applies

- [x] Give each skill two exams in [applicability.ts](src/applicability.ts) (`evaluateSkillExams`, `evaluateApplicability`). Test computation independently of selection. With `[2,2,5]`, addition produces 9 and distinct addition 7; underspecified requests elicit clarification; missing skills cause bounded refusal (`test/applicability.test.ts`).
- [x] Build a host referee in [referee.ts](src/referee.ts) for the [18 Quartz probes](acceptance/quartz.json) (`lab/quartz.ts`, `test/quartz.test.ts`). Load one stage at a time; agent receives only query and permitted observations. Score all six stages after 3 restarts and 4 controller generations, plus an independent unseen world (`Obsidian`) with zero hardcoding.
- [x] Log offered versions, choice, execution/pinning and verdict separately (`use_decision` table). Re-pin the selected version immediately before use. Search for the smallest distinguishing witness via `findDisagreement` and ask only when rivals disagree on consequence.

**Gate.** Both `typed` and `language` channels pass 18/18 public probes (20/20 slots, 12/12 known, 7/7 unknown, 1/1 clarify, 2/2 mixed, 0 superseded or withdrawn citations, marker survival verified).

### M4 · Teach an unfamiliar successor

- [x] Keep `continuum/1` private and define `experiment/1` in [experiment.ts](src/experiment.ts) as five verifiable files (`manifest.json`, `question.json`, `methods.json`, `experiments.json`, `limits.md`) built strictly by inclusion.
- [x] Run isolated proposer, critic and clean successor roles in [lab/experiment.ts](lab/experiment.ts) and [test/experiment.test.ts](test/experiment.test.ts). Receiver validates digests, required operations, checkers and both local exams before adopting.

**Gate.** Different controller solves unseen cases (`SPRUCE`) and declines near-misses. Removing a required Intent operation (`trim`) yields a safe bounded refusal (`unsupported_operation`). Private sealed examples, active jobs, approvals and notes never cross the boundary.

### M5 · Measure whether intelligence accumulates

- [x] Exercise five synthetic worlds (`stations`), two controller replacements per world, a rule change and a final exam, then repeat with a second world family (`harbors`) in [benchmark.ts](src/benchmark.ts), [lab/benchmark.ts](lab/benchmark.ts), and [test/benchmark.test.ts](test/benchmark.test.ts). Compare `cold`, `transcript`, `reviewed`, `without_counterexamples`, and `oracle_routing`.
- [x] Report per-world and aggregate useful coverage, unsupported answers, recurrence, adaptation delay, cost of caution, harmful reuse, paired differences and resource costs (calls, bytes, elapsed time, human labels), with zero scope leaks, unapproved effects, withdrawn reuse or hidden-label exposure.
- [x] Transfer the boundary intervention invariant (`boundaryPopulationOrigin` -> `testAnalogyTransfer` in [transfer.ts](src/transfer.ts)): accepts target-domain library membership (`+1, 0`) and rejects library visits (`0, 0`) even when words and input shapes match.

**The capability gate remains open.** Each comparison group in `lab/benchmark.ts` uses different scripted decision rules. Passing those scenario checks confirms the expected behavior of those rules. The design cannot isolate the contribution of memory. The report distinguishes `scenarioChecksPassed` from `capabilityClaimValidated`.

**A narrower result.** [The paired trial](lab/paired.ts) always picks the first eligible option or abstains. It reopens SQLite twice with new controller IDs and identical decision logic. Ten synthetic entities share the same question templates. Each condition uses 40 controller calls. The reviewed condition adds one independent selection verdict per entity. The typed condition supplies property metadata from the start.

| Evidence | Initial errors | Repeat errors | Paraphrase errors | Correct marker answers |
| --- | --- | --- | --- | --- |
| Unreviewed | 10/10 | 10/10 | 10/10 | 10/10 |
| Reviewed | 10/10 | 0/10 | 0/10 | 10/10 |
| Typed | 0/10 | 0/10 | 0/10 | 10/10 |

Exact matching alone left all ten paraphrases wrong. Matching a single known property lets the controller abstain on the population questions while retaining the marker. This result is limited to the tested vocabulary and templates.

- [ ] Evaluate unseen properties, near misses and altered evidence with the same model, prompt, tools and budget in each group. Hold labels outside the runtime until scoring. Count the independent review cost, lost valid answers, errors and abstentions. Then repeat with different successor models.

## What becomes possible after the gates

**Workflows agents can revise.** Keep Intent small, deterministic and pure. Add a separate typed execution graph for goals, delegation, budgets, approvals, verification, checkpoints and recovery. Agents can propose a version, fork it, pause it or roll it back. Test a recurring workflow across a provider change before expanding the language.

**Teams that learn whom to ask.** Record verified outcomes by task family, difficulty, controller version, cost and latency. Let a coordinator compare a specialist, a cheaper model and a deterministic skill under the same budget. Requalify routing after replacement. Promote a routing change only when it improves held-out work, and keep the prior policy available for rollback.

**A library of reproducible disagreements.** Begin with two isolated processes exchanging a directory. Index open questions by the observation that would distinguish rival methods. A future model may contribute the single test that settles an old question. Expand to other runtimes or distributed coordination only when local conformance tests expose a concrete need.

## Start a development session

Run both commands from the repository root with Node.js 24.12 or newer and full Git history.

```sh
node results/verify.mjs
node lab/turns.ts --json
```

Read [AGENTS.md](AGENTS.md) for existing invariants and run `node lab/paired.ts` before extending the evaluation. Leave a reproducible witness, a reason for the decision and the next unanswered question with every milestone.
