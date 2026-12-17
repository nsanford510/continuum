# Continuum protocol 1

The process reads one host request per line of UTF-8 JSON. Each reply contains `id`, `ok` and either `result` or `error`. Scope defaults to world `local` and actor `main`. A missing database path means the state is in memory only.

```powershell
Get-Content examples/learn.ndjson | node src/cli.ts
node src/cli.ts --db demo.sqlite --world lab --agent scout --team reviewer,editor
```

```sh
node src/cli.ts < examples/learn.ndjson
node src/cli.ts --db demo.sqlite --world lab --agent scout --model local --url http://127.0.0.1:8080/v1 --select
```

Use `CONTINUUM_API_KEY` only if your chosen endpoint needs it. The host accepts an HTTPS base URL or HTTP loopback. Keep credentials out of the input stream. `--select` restricts model turns to the eligible record or procedure choices and abstention.

## Host requests

Start with `{"id":1,"op":"describe"}` for the capability list. Every operation can include a configured `agent`. A run always retains its original world. This process is a privileged host interface. Never relay arbitrary model output to it.

| Operation | Required data | Behavior |
| --- | --- | --- |
| observe | observation with kind, key, text and source | Optional typed value, expiry in epoch ms, aliases, confidence, requiresAny and upstream IDs in depends. Set correct at request level to resolve a conflict. |
| resolve | key | Optional kind and as-of time in at. Returns known, disputed or unknown with evidence IDs. |
| recall | query | Optional options object with maxBytes, limit, automatic, at, notes, kinds and vector. |
| qualify | memory, requiresAny, source | Attach explicit relevance conditions to a record using its ID. |
| rate, retire | memory | Rating accepts a helpful boolean. Retirement removes a record from active use. |
| consolidate | optional keep | Retire redundant and stale material. |
| teach | contract, split, cases, source | Distinct input and expected pairs. Split is train or sealed. |
| propose | contract, program, source | Stage an untrusted procedure. |
| evaluate | contract, description | Optional proposal ID. Otherwise synthesize a program. |
| practice | exercise, input, expected | Exercise contains contract, description and source. Accept an optional prior receipt ID. |
| rehearse | exercise | Try learning from already committed cases. |
| catalog | none | Active procedure versions, descriptions and test evidence. |
| apply | contract, input | Optional pinned version. Returns output, skill ID and a durable receipt. |
| grade | receipt, expected, source | Supervise once, with evidence independent of the model. |
| routes | input, allowed | Rank compatible known procedures, with optional query. |
| dispatch | input, allowed | Closed-set use only. Execute if exactly one allowed procedure fits. |
| compute | program, input | Evaluate pure Intent without saving a skill. |
| start | goal | Optional input, limits and submission metadata. Returns a durable job ID. |
| step, drive | run | Advance one batch or continue until blocked or terminal. Requires a model. |
| status, journal, cancel | run | Read the snapshot or decision log, or cancel safely. |
| learning | run | Inspect local decisions, pending checks, expired checks and journal coverage without invoking a model. |
| timeline | run | Return the [owner's timeline](docs/INTERFACE.md) without raw evidence or delegated frames. The trusted host must authorize the owner. |
| claims | slots or query | Resolve typed slots or interpret a query. Optional operationId and query vocabulary. |
| direct | operationId, request | Resolve a key or apply a pinned contract version to an input. Retrying the same operation revalidates the evidence. |
| feedback | event | Accept a trusted grade, example or selection verdict with a stable source and ID. See the [feedback type](src/feedback.ts). |
| withdraw | source | Invalidate dependent uses within the agent's scope. Retained records can still contain the original data. |
| pack | none | Export the private state of one actor. |
| restore | capsule, trustedDigest | Restore into a fresh scope after checking the chain and trusted digest. |

Examples of independent requests follow. Start with the learning stream for the label contract.

```jsonl
{"op":"recall","query":"Mallow beacon","options":{"maxBytes":1100,"automatic":true}}
{"op":"compute","program":[["split","|"],["at",-1],["trim"],["upper"]],"input":"dusk| pine "}
{"op":"dispatch","allowed":["label"],"input":"jet|cloud"}
{"op":"catalog"}
```

## Local learning report

`engine.learning(runId)` and the host request `{"op":"learning","run":"<run-id>"}` return the same `learning-report/1`. Supply the original world and database when reopening the host. This is a privileged cross-frame diagnostic. The controller protocol cannot read the ledger.

| Field | Meaning |
| --- | --- |
| world, run, revision, firstRevision | Snapshot identity and first revision tracked by the new engine. Older untouched runs have a null firstRevision. |
| events | One row per accepted frame, actual join or tool observation. The key includes the world, agent, run, revision or effect ID, frame and phase. Treat keys as opaque strings. |
| disposition | Each event has one of `none`, `withheld`, `repeat` or `candidate`. A repeated item references its existing scoped candidate. A new event can have several consequences. |
| pending, expired | Checks created by this run with their source event key, candidate, checker, target, origin, policy, age, expiry, attempts and zero paid budget. A duplicate does not create a second check. |
| reviews, feedback | Current check states and later verdicts. A verdict can arrive after the last run revision. |
| missing, unexpected | Differences between expected journal keys and recorded keys. Both arrays should be empty. |

The optional fifth argument to `Engine.start` and the NDJSON `submission` field tag a new observation or correction. The trusted host assigns a stable source ID. The input is consumed for review on the first committed root frame. Corrections remain unverified. The model cannot supply a host label.

```json
{"op":"start","goal":"Check the corrected record","input":{"marker":"BASIL"},"submission":{"kind":"correction","source":"registry.1"}}
```

For synthetic local work, the default policy is `synthetic-local/1`. A TypeScript host can set `learning: { version: 'fixture/1', retain: event => event.agent === 'reader' }`. Use a synchronous deterministic function and change the version when its meaning changes. Only explicit true permits retention. Denial, an exception or a changed version withholds further learning for that frame. The engine suppresses provisional writes, rejects operations requiring portable receipts, and redacts restricted delegate reports. Approval and tool capabilities are still governed by the host.

The filter is limited to learning and the related provisional writes. Run state and operational journals can contain plaintext inputs and outputs. Do not admit a workload if its operational metadata or content cannot be stored. These records do not provide erasure or isolation from a privileged host.

## Controller actions

The general controller receives a bounded Context and returns exactly one Action. Import the TypeScript types from `src/index.ts`. The scheduler validates every reply and charges the model turn before dispatch. Bad actions consume budget.

| Action | Fields | Outcome |
| --- | --- | --- |
| answer | value | End a frame with a model-produced answer. |
| abstain | reason | End a frame with an explicit refusal to guess. |
| recall | query | Add search results to observations. |
| resolve | key | Add a typed fact result. |
| note | text | Store a permitted provisional note up to 512 UTF-8 bytes. Reuse does not extend its seven-day expiry. |
| cite | memory | Return the fact identified by an eligible current memory ID. |
| perform | contract, version | Execute the named version against the original input and return its exact output. |
| apply | contract, input | Execute a verified procedure and add its receipt to observations. |
| propose | contract, program | Submit a candidate for separate host evaluation. |
| compute | program, input | Perform an isolated transformation. |
| delegate | tasks | Each task names agent, goal and input. A parent receives ordered reports after children finish. |
| tool | name, input | Request a host-granted callback. Effects wait for owner approval. |

The host may supply a custom Model with `id` and `async decide(context, signal)`. The scoped context includes the original task, available team and tools, a versioned skill catalog, eligible evidence, remaining budget and recent observations. When space runs short, old observations are dropped and a large newest observation may be explicitly clipped. The journal retains the decisions separately.

### Effects and recovery through the SDK

```ts
const blocked = await engine.drive(id)
if (blocked.status === 'approval') {
  const request = engine.pending(id).find(x => x.status === 'approval')
  // Present this precise request through a trusted approval interface.
  // Supply an externally authorized boolean and the exact displayed digest.
  if (request?.digest && typeof approvedByOwner === 'boolean') {
    engine.decideEffect(id, request.digest, approvedByOwner)
    await engine.drive(id)
  }
}
```

Host callbacks declare a version, description, mode and async run function. Pass the supplied idempotencyKey to the provider. Increment the version whenever behavior or destination changes. An approved request is rechecked before dispatch. An expired dispatch lease, timeout or unknown write outcome enters `uncertain`. Use `engine.pending(id)` to retrieve the ID. Only after independent confirmation, supply `engine.reconcile(id, effectId, confirmedResult)` and resume. Never blindly retry. Cancellation discards subsequent model replies. It cannot retract an in-flight external write.

A caller must invoke step or drive after a restart. There is no persistent scheduler process. Expired model leases are recoverable and prior reservations remain charged. Defaults bound the job to 24 controller turns, 12 frames, depth 3, 3 simultaneous model calls, 16,000 bytes of context per turn, a 10-minute deadline and 45-second call timeouts. Limits are count and time controls. Provider fees depend on the configured service.

## Intent/1

A program is an array of JSON tuples. Each consumes the preceding JSON result. The empty program is identity. No instruction can read external resources, inspect policy, change the database or evaluate arbitrary source code.

```json
[
  ["where", "unit", "kg"],
  ["map", [["get", "amount"]]],
  ["record", {"total":[["sum"]],"count":[["count"]]}]
]
```

| Operation | Operands | Semantics |
| --- | --- | --- |
| trim, upper, lower, words | none | Text normalization and whitespace tokenization |
| split, join, prefix, suffix | string | Literal delimiter or text |
| replace | string, string | Literal substitution |
| at, take, drop | integer | Array or Unicode code point indexing and slicing |
| count, reverse | none | Array or string operations |
| get | key | Own object field |
| sort, unique, sum | none | Homogeneous ordering, structural deduplication or numeric sum |
| number, string, abs, round | none | Conversion and arithmetic |
| add, multiply | number | Finite arithmetic |
| map | subprogram | Apply to each array element |
| where | key, value | Filter on structural equality |
| if | value, then program, else program | Branch on current value |
| record | object of programs | Evaluate all fields against the same input |

The interpreter limits each pipeline to 16 operations, nesting depth 5, 8 KiB of program JSON, 16 KiB of intermediate data, 512 array elements for list operations and 1,024 instruction executions by default. Search explores a smaller vocabulary, at most five steps and 8,000 candidate transitions by default. Its frontier is bounded. An unsuccessful search is an ordinary result.
