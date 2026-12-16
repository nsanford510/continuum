# Continuum roadmap and implementation plan

**What can the next agent do after the model that discovered the solution is gone?**

Continuum should make useful discoveries survive their authors. A model explores a problem. The runtime preserves a permitted observation, tests the proposed solution, and turns successful work into a capability another agent can inspect and run. When a capability fails, its successor should inherit the smallest experiment that explains why.

Every committed turn must ask what changed. An honest answer can be *nothing*, *already seen*, *private*, or *still unknown*. The engine should spend no extra model call to reach that decision. Over many model replacements we want the stock of **independently reproducible capabilities** to grow. A correction or withdrawal must be able to reduce what the agent can do today.

## The demonstration to build next

Give an agent five labelled examples of uppercasing the last field of a ticket. All five lack surrounding spaces. Its procedure appears to work. Then it sees `"east| moss "`.

| Moment | What the runtime should do | Proof |
| --- | --- | --- |
| The program returns `" MOSS "` | Save the receipt, the chosen version and a separate question about selection | The answer alone earns no support |
| An example suggests `"MOSS"` | Preserve the disagreement and let a successor decline the uncertain result | Reopen SQLite with the first controller gone |
| The contract owner's fixture independently confirms `"MOSS"` | Grade the original receipt once, suspend the failing version and retain this regression | A replayed label has no effect, and the next request cannot use the failed version |
| Fresh examples arrive | Compare a preserving program with a trimming program, then test the repair against fresh sealed cases and old failures | No program sees its final exam or supplies its own expected answer |
| A different controller inherits the result | Execute the repaired method without generation when the request is unambiguous | Return `"MOSS"` for the last field, decline the same method for a first-field request |

**Today the two demonstrations are separate.** [Turn accounting](lab/turns.ts) reaches the second row using a scripted comparison. [The existing repair demo](lab/demo.ts) exercises host-driven grading and repair. Milestone 2 connects them. Milestone 3 proves the last row under ambiguous requests.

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

### M2 · Close the feedback loop — next

Build in this order. Proposed file names below identify work for the next contributor.

| Change | Implementation | Acceptance test |
| --- | --- | --- |
| **2.1 Replay one trusted correction** | In `test/feedback.test.ts` start with the ticket discrepancy above. Add a host-only fixture adapter in `src/feedback.ts`. Bind each label to world, agent, source namespace, external event ID, contract, original receipt and target version. | The same ID and content apply once. Conflicting reuse fails. A stale label follows the old receipt. A replacement version is suspended only if it independently fails the same valid case. |
| **2.2 Finish work after interruption** | Add scoped leases, due times, attempts and one committed verdict per obligation in `src/store.ts`. In `src/review.ts` claim one job, run a bounded pure checker outside SQLite, then revalidate the lease, policy, expiry, source and version atomically. | Stop after claim, during the check and before saving. A new worker completes once. A stale worker cannot publish. Allow up to three transient attempts, zero paid calls and an explicit unresolved state. |
| **2.3 Make improvement automatic** | Let a local runner service due work after commits and on restart. Adapt [School](src/learn.ts) and [Practice](src/practice.ts) to consume validated results without grading twice. Retest old failures before restoring an ancestor. Trigger bounded synthesis only when new independent labels make a test possible. | The full ticket scenario runs from a stream of fixture events without a manual review call per turn. With no trusted label, the disagreement stays open. A failed repair leaves the slot empty unless an ancestor passes. |
| **2.4 Cover model-free work** | Add a host entry point for direct lookup and execution with a stable operation ID. Keep pure helpers side-effect free. Record the served version, receipt and review outcome. | An exact eligible request needs zero model calls. Retrying the same request creates no extra receipt or check. Reusing its ID with changed content fails. |
| **2.5 Make withdrawal enforceable** | Track source roots and reverse dependencies for claims, notes, methods, caches and exports. Block use immediately on withdrawal. Invalidate dependent reviews before cleanup. Require independent surviving evidence to rebuild. | Withdraw a source during review. Restart and restore an old snapshot. The stale result stays blocked while a matching fact in a different scope survives. Report remaining copies and retention delays. |

**Gate.** Run the scenario twice, once normally and once with a restart at every durable boundary. Compare active versions, regressions, outstanding work, calls and effect counts. A delayed verdict must add a new event and preserve the original decision. Keep all workloads synthetic until deletion has been tested against actual stored bytes.

### M3 · Learn when a capability applies

- [ ] Give each skill two exams. Test the computation independently of the decision to use it. With `[2,2,5]`, addition must produce 9 and distinct addition 7. An underspecified request should elicit a question. A missing skill should cause a bounded refusal.
- [ ] Build a host referee for the [18 Quartz probes](acceptance/quartz.json). Load one stage at a time. The agent receives only the query and current permitted observations. Score all six stages after restart and controller replacement. Record known, unknown and clarification slots separately, including mixed requests.
- [ ] Log offered versions, choice, execution and verdict separately. Pin the selected version again immediately before use. Search for the smallest input that makes rival interpretations disagree and ask for a label only if it matters.

**Gate.** Pass all 18 public probes with exact evidence IDs and no superseded citations. Report typed requests and language interpretation separately. Keep the marker available while population moves from unknown to known, ambiguous, corrected and withdrawn. Reserve new names, wording and boundary definitions for an independent exam.

### M4 · Teach an unfamiliar successor

- [ ] Separate resuming an authorized private job from sharing an experiment. Keep `continuum/1` private. Define `experiment/1` with a public contract, implementation, rival, applicability guard, counterexample, checker, provenance, costs and unresolved limits.
- [ ] Use isolated proposer, critic and successor roles. Give the successor a clean store, no conversation, no original model, and only the explicitly released package. The receiver decides what to adopt after running both exams locally.

**Gate.** A different controller solves unseen cases. Removing a required Intent operation yields a safe refusal. No original approvals, credentials, active jobs, private examples or hidden tests cross the boundary.

### M5 · Measure whether intelligence accumulates

- [ ] Pre-register five synthetic worlds, two model replacements per world, a rule change and a final untouched exam. Compare cold, approved transcript, reviewed inheritance and inheritance without counterexamples. Use oracle routing as an execution control. Match tool access, budgets, context and feedback timing.
- [ ] Report correct supported answers over all supported requests, unsupported claims, repeated mistakes, adaptation time, needless questions, harmful reuse and total work including verification and maintenance. Publish per-world denominators, losses and paired differences.
- [ ] Transfer the reason for an error. A resident inside a town but outside a station district changes only one count. Let a new agent construct its own equivalent test for library membership. A membership-based shortcut must fail when the question asks for visits.

**Gate.** Claim a capability gain only when reviewed inheritance beats both cold and transcript baselines at matched budgets without increasing unsupported answers, then repeats on a fresh world family. Report equal quality at lower cost as an efficiency gain. Any scope leak, unapproved effect, withdrawn source reuse or hidden-label exposure invalidates the run.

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

Read [AGENTS.md](AGENTS.md) for existing invariants. Begin **2.1** with a failing test for an independent label arriving after a controller change. Leave a reproducible witness, a reason for the decision and the next unanswered question with every milestone.
