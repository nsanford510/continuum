# Continuum

An experimental, local-first agent runtime for carrying evidence and executable procedures across model changes. Its public interfaces are a TypeScript library and a JSON-lines host process. It makes no network calls during normal offline execution. There is no hosted service, background daemon, bundled model or connection to an existing application.

**The goal is for a successor to solve a problem its predecessor already solved, explain why the solution fits, and stop using it when the evidence changes.** See the [roadmap and implementation plan](ROADMAP.md), [original vision](docs/original/Continuum-Vision.pdf) and [engineering blueprint](docs/original/Continuum-Blueprint.md).

## Inspect a handoff

Run `node lab/succession.ts` to see a trusted correction survive a restart and lead to a tested repair. Run `node lab/paired.ts` to compare repeated mistakes under the same scripted controller. The [interface guide](docs/INTERFACE.md) includes a read-only run timeline and sample JSON.

Run `node lab/turns.ts` to watch one scripted agent leave a discrepancy for a successor. Add `--json` to receive a `learning-report/1` from a host with no model. The report lists committed decisions, pending checks and coverage discrepancies. It does not promote claims. [Agent handoff](AGENTS.md) explains the design decisions, regression tests and next experiment.

## Run the experiments already in the archive

Use Node 24.12 or later with built-in SQLite and native type stripping. Run these commands from the repository root. No package installation or API key is needed.

```sh
node lab/demo.ts
node lab/replay.ts
node lab/audit.ts
node --test test/*.test.ts
```

**Demo** learns how to read a ticket from five labels. A counterexample breaks the first procedure. The engine quarantines it and learns a repair. The first database closes, a second imports the agent, and a different scripted controller finishes an interrupted job after an approval. The delivery target is an in-memory counter. This is a reproducible mechanics check.

**Replay** verifies the saved history and runs the three learned programs against 12 new inputs. It adds a fourth skill to test ambiguity. **Audit** recalculates the published scores from recorded decisions, including the mistakes. The model experiment used two actual local models, with separate scripts for model-independent checks. See [the experiment record](EXPERIMENTS.md).

## A small learning system

```ts
import { Store, School, Practice, Mind } from './src/index.ts'

const db = new Store('notebook.sqlite')
const actor = { world: 'field', agent: 'scout' }
const mind = new Mind(db, actor)
const school = new School(db, actor)
const practice = new Practice(school)

mind.observe({
  key: 'Mallow',
  kind: 'fact',
  value: 'orange',
  text: 'Mallow has an orange beacon.',
  source: 'sensor.log.17',
  requiresAny: ['beacon']
})

const task = { contract: 'label', description: 'Uppercase the final field', source: 'fixture.oracle' }
for (const [input, expected] of [
  ['n|blue', 'BLUE'], ['s|fern', 'FERN'], ['e|v|clay', 'CLAY'],
  ['w|oak', 'OAK'], ['b|dune', 'DUNE']
]) practice.review(task, input, expected)

console.log(mind.resolve('Mallow'))
console.log(school.apply('label', 'h|new|leaf').output)
const capsule = db.pack(actor)
db.close()
```

The example expects a fresh database. Repeated inputs are deliberately rejected when building a new training set. For a stateless exercise, use `new Store()`.

## How the engine works

| Layer | Responsibility |
| --- | --- |
| Store | Transactional SQLite state, per-agent hash chains, search projections and portable history |
| Mind | Structured facts, relations, preferences, tentative notes, feedback, expiry and dependency-aware recall |
| Intent | Validated JSON programs that transform a single value with no external effects |
| School | Private validation cases, immutable skill versions, evaluation receipts and rollback |
| Practice | Supervised learning from a sequence of independently verified outcomes |
| Engine | Model turns, bounded parallel delegates, checkpointing, capability checks, approvals and reconciliation |
| Learning | Scoped decisions, duplicate detection, outstanding independent checks and journal reconciliation |
| Selector | Narrow model interface for pointing to a record or compatible procedure |
| Host stream | Local NDJSON control plane for other processes |

### Memory

A world and an agent identify a private memory partition. Conflicting assertions for a single key produce a dispute. The trusted host settles it by supplying a corrected observation with `mind.observe(observation, true)`. A dependency ID that becomes unavailable invalidates downstream claims. Historical queries can reconstruct prior knowledge with a millisecond timestamp. Use distinct keys for independent properties. Use `requiresAny` or `qualify` to require a property name or an approved phrase for automatic retrieval.

`resolve` returns an exact value or an explicit unknown or dispute. `recall` supports broader discovery. Context construction requires an entity or alias match for automatic insertion, with an optional high-similarity alternative for callers providing vectors. Automatic context excludes unverified notes. Explicit model recall can surface provisional notes as untrusted material. Ranking combines overlap, stem matches, confidence, feedback, recency and optional same-space vector similarity. Embeddings are caller-provided. Changing embedding models does not silently mix incompatible coordinates.

`consolidate` retires stale, duplicate and surplus episodic material from active use. The historical log keeps its contents. Retirement is not erasure. Protect the database and exports as sensitive data. History and active run logs can grow over time.

### Learning

The agent may propose Intent programs. Only the trusted host supplies labels. `Practice.review` collects three distinct example inputs for training and requires two further unseen challenges. An available proposal gets priority. Otherwise the engine searches a bounded subset of the language, pruning equivalent intermediate results. A passing program is executable without a model. A failed challenge is consumed, later serving as regression evidence. A new challenge needs fresh labels. If updating a working program manually, `School.evaluate` accepts a challenger only for a new passing case or a smaller serialized program with equal coverage. Size is a simplicity proxy.

A host can submit `school.grade(receipt.id, expected, source)` on a real outcome. A counterexample quarantines a failing current version. The engine checks ancestors against all available evidence and restores a passing version or leaves no active skill. Direct `School.grade` handles monitoring. `Practice.review` additionally attempts re-learning when enough fresh challenges arrive. A changed ground-truth contract needs a new name. Training examples, tests and provenance are portable.

This is supervised program induction and controller adaptation. No model weights are updated. The small defaults help reproduce behavior. Passing a few cases offers limited assurance. Use larger, diverse and independently sourced challenge sets for valuable work. The host is responsible for the quality of those labels.

### Two ways to change models

1. **Continue a live job** by opening the same SQLite database with the same world and a new model adapter. Drive the existing run ID. The next available turn uses the new model. Checkpoints and pending approvals remain in the local database.
2. **Transfer the learned agent** with `db.pack(scope)`, then `fresh.restore(newScope, capsule, trustedDigest)`. The destination must be empty. Supply a digest independently pinned by your trusted host. Hashes reveal changes relative to that digest. They do not authenticate an unknown sender. The capsule contains the private evidence log, labels, notes, skills, versions, outcomes and receipts. Active jobs, host permissions, provider keys and tool implementations stay behind. The recipient reconstructs its indexes on import.

## Connect a controller

```ts
import { Engine, Store, OpenAIModel, selector } from './src/index.ts'

const db = new Store('notebook.sqlite')
const llm = new OpenAIModel({ id: 'local-model', baseURL: 'http://127.0.0.1:8080/v1' })
const engine = new Engine(db, {
  world: 'field',
  roles: {
    scout: { mission: 'Use verified records and procedures.' },
  },
  models: { default: selector(llm) },
  limits: { calls: 4, parallel: 1 }
})
const run = engine.start('scout', 'Apply label to the original input.', 't|vine')
console.log((await engine.drive(run.id)).frames[0])
db.close()
```

This example assumes the field notebook above and a running model service. The selector needs JSON Schema support. Use the model instance directly for open-ended tasks. The general loop needs reliable JSON action generation. The two small models performed poorly in that mode. The `workersAI` adapter accepts a binding supplied by a host. The SQLite runtime uses Node and has not been deployed or tested as a Cloudflare Worker.

## Operating limits

The trusted host defines agent identities, roles, tools and budgets. Models cannot approve their own effects. Pure tools must be side-effect free. Each external effect requires the host to approve an exact digest. If a dispatch becomes uncertain, the host should check the external receipt and call `reconcile` once. The engine never automatically repeats an uncertain write. External systems must implement idempotency for strong delivery guarantees.

Use local trusted hosts only. SQLite holds plaintext state. A role boundary controls what the model is given, and does not isolate processes with access to the same database. Trusted callbacks execute in the host process. Do not install untrusted callbacks. Use independent process isolation for untrusted code. The engine has no bundled shell, browser, mail, repository or network tools. A configured remote model receives its task context. No credentials are needed for the offline experiments.

See [the machine protocol](PROTOCOL.md) for the CLI, Intent, receipts and examples. For contributor type checks run `npm ci --ignore-scripts` followed by `npm run check`. The compiler and type declarations are development-only dependencies.
