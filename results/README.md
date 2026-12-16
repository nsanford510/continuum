# Local verification

Run `node results/verify.mjs` from the repository root in a full clone with Node.js 24.12 or newer. The verifier reads the original engine from [its Git commit](https://github.com/nsanford510/continuum/commit/4f4410f1b6f96104c1e45837827fd977e5f7a402) and checks the [original digests](../docs/original/checksums.json). It also checks the ten current evidence files, runs the test suite, compares archived results and exercises both handoffs. No second checkout, model or package installation is needed.

| Check | Supplied engine | Current engine |
| --- | --- | --- |
| Node tests | [33 passed](baseline/test.log) | [70 passed](current/test.log), including the 33 originals |
| Archived trial audit | [Original](baseline/audit.log) | [Matching counts](current/audit.log) |
| Replay | [11/12 exact facts, 12/12 closed-set procedures](baseline/replay.log) | [Matching replay](current/replay.log) |
| Scripted demo | [One delivery](baseline/demo.log) | [One delivery](current/demo.log) |
| Four-turn handoff | Unavailable | [Readable trace](current/turns.log) and [machine report](current/turns.json) |
| File integrity and end-to-end verification | 47 original digests | [Verification log](current/verify.log) |

The [initial failing test](baseline/red.log) showed no decisions for checkpoint revisions 3, 5 and 7. It also showed that the diagnostic method was missing. Two more cases were subsequently added to [coverage.test.ts](../test/coverage.test.ts). Local paths have been shortened in the failure log.

## Reproduction

These commands run on Node v24.22.3 on Windows. Each run uses fresh synthetic data or the checked-in evidence. Timestamps and generated IDs can vary.

```sh
node --test test/*.test.ts
node lab/audit.ts
node lab/replay.ts
node lab/demo.ts
node lab/turns.ts
node lab/turns.ts --json
node results/verify.mjs
```

The [optional type check](current/typecheck.log) used locally available TypeScript 6.0.3 and Node declarations 25.9.5. For a check using the locked development versions, run `npm ci --ignore-scripts` and `npm run check`.

The successor in the scripted four-turn trace observes conflicting outputs and abstains. The engine leaves four checks pending. The result establishes durable accounting and recovery. See the [roadmap](../ROADMAP.md) for automatic grading, withdrawal, applicability and the proposed transfer study.
