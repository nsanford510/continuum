# Building the first Continuum interface

The first useful screen is a timeline of one run. Show the original decision next to the later independent verdict. Keep a pending check visible even after the task has finished. A method can produce the right value for the wrong question.

## Parallel development

The UI can live in `apps/web/`, its trusted adapter in `apps/server/` and infrastructure definitions in `infra/`. Use separate branches and package manifests. The learning work owns `src/`, `test/`, `lab/`, the SQLite migrations and root package files. Keep the public regression fixtures and historical evidence unchanged.

Start with the local engine on Node 24.12+ and a disposable synthetic database. No external account or model is needed. A production deployment and a change of storage backend are separate decisions. Keep live data out of this prototype.

## One read-only contract

Import the `LearningTimeline` type from `src/index.ts`. The trusted host calls `engine.timeline(agent, runId)`. A host driving the local JSON-lines process can equivalently send this message.

```json
{"id":"view-1","op":"timeline","agent":"reader","run":"<run-id>"}
```

The reply wraps the projection as `{id,ok:true,result}`. Use `result` as the response body of a future authenticated read endpoint. This example is intended for mocking.

```json
{
  "schema": "learning-timeline/1",
  "run": "example-run",
  "revision": 3,
  "status": "done",
  "coverage": "complete",
  "turns": [
    {
      "revision": 3,
      "at": 1700000000000,
      "phase": "frame",
      "operation": "perform",
      "disposition": "candidate",
      "reason": "ungraded_receipt",
      "checks": [
        {"checker":"grade-receipt/1","state":"completed","attempts":1,"expires":1700604800000},
        {"checker":"check-selection/1","state":"pending","attempts":0,"expires":1700604800000}
      ],
      "verdicts": [
        {"at":1700000000100,"kind":"grade","verdict":"conflict","stale":false,"suspended":true}
      ]
    }
  ]
}
```

- Times are Unix milliseconds. Display the array in order. Several entries may share a revision. A delayed verdict can arrive without changing the run revision. Poll or invalidate the whole view, even on a completed run.
- `coverage` is `complete`, `mismatch` or `untracked` for a legacy run. It measures accounting for tracked transitions only. A complete run can still contain errors.
- `none`, `repeat`, `candidate` and `withheld` are decisions made at commit. Never relabel an earlier candidate as verified simply because it was stored. Show the later verdict separately.
- `grade-receipt/1` asks whether the method executed correctly. `check-selection/1` asks whether the method or fact applied here. The remaining names are open obligations. Distinguish pending, leased, expired, cancelled, unresolved and completed. Show the literal name as a fallback for a future checker.
- The projection intentionally omits task text, returned values, evidence references, external identifiers and child-agent events. A stale verdict refers to an older version. A suspended method had no passing replacement at grading time.
- The owner must be derived from the authorized session. Keep the world, agent and run bound together on the server. The host must enforce access. Never proxy the privileged CLI to a browser or pass user-controlled operations through it. Keep the database, histories, raw reports and fixture callbacks on the host.

Run `node --test test/timeline.test.ts` for a contract example with delegation. Use `node lab/succession.ts` to see the story behind the screen. The engine still has no HTTP server, identity service or hosted dashboard.
