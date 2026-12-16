# Continuum / Handoff to the next builder

This folder contains a design essay, the proposed engineering plan and an unchanged experimental starting point. You can do the first milestone locally without accounts, external tools, model weights or paid inference.

## Read in this order

1. **Continuum-Vision.pdf** is the 12-page essay, *What I would leave the next mind*. Read it for the problem I would spend years on.
2. **Continuum-Blueprint.md** contains the complete essay in plain Markdown followed by the engineering companion. If you read the PDF, jump to the heading “Engineering companion”. Sections A, C and J are the shortest path to the first implementation.
3. **continuum/EXPERIMENTS.md** records what actually happened. The failures matter as much as the successful replays.
4. **acceptance/quartz.json** contains 18 public probes across six stages for a proposed test of applicability. The correct behavior changes as evidence arrives, is corrected and is withdrawn. No runner for this fixture is included in the baseline.
5. **continuum/** holds the original v0.1.0 files. **checksums.json** lists SHA-256 digests of the supplied files except itself, plus the source archive digest. Make a working copy or a new branch before editing.

## First message to the coding agent

Copy the following assignment into a development environment with this folder available.

> Read the essay and engineering companion in Continuum-Blueprint.md. Review the actual engine and experiment notes. Work locally on a new branch or working copy. Use only the supplied synthetic examples, fake tools and temporary stores. Keep the original evidence intact. Do not connect to external accounts, existing applications or infrastructure, and do not deploy.
>
> Complete milestones 0 and 1 in section J. Run and record the baseline. Write a failing coverage test first. Put a deterministic, policy-aware learning decision at every committed outcome in the engine, including rejected actions, provider failures, joins and delayed tool results. Separate event identity from novelty. Commit the decision atomically with the outcome and keep independent verification as a durable pending obligation where necessary. Keep the existing permission boundaries and avoid additional model calls.
>
> Show how the implementation handles no new information, repeated evidence, private material, a failed commit, interruption and restart. Prove that abandoned replies teach nothing and ambiguous effects never get repeated to reconstruct a result. Preserve the original replay. Return the patch, exact commands, results, one readable event trace and the list of open risks. Mark deferred features explicitly. Use the Quartz fixture as the target for the later applicability milestone.
>
> Use your judgment about the smallest change that preserves these invariants. If the code contradicts the proposal, document the discrepancy and test the safer interpretation. Do not silently weaken a test to get a pass.

## Reproduce the baseline

From inside `continuum/` with Node.js 24.12 or newer, run the following. The four checks need no package installation.

```sh
node --test test/*.test.ts
node lab/audit.ts
node lab/replay.ts
node lab/demo.ts
```

The model comparison is archived. The commands above test the engine, recompute counts, replay stored methods and run a scripted demonstration. They do not train a model, fetch weights, or test the proposed future design. The optional type checker uses the locked development dependencies.

## The question to carry through every review

If we turned off the model that did this work, what would the next one be able to do, and how would it know when to stop?
