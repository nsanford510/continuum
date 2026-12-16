import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ensure, equal, Store, Mind, School, dispatch, verifyCapsule, Practice } from '../src/index.ts'
import type { Capsule } from '../src/index.ts'
const folder = resolve(process.argv[2] || 'evidence')
const read = (name: string) => JSON.parse(readFileSync(resolve(folder, name), 'utf8'))
const agent: Capsule = read('agent.json'),
  trial = read('trial.json')
verifyCapsule(agent)
const db = new Store(),
  who = { world: 'new', agent: 'reader' }
db.restore(who, agent, trial.digest)
const memory = new Mind(db, who),
  school = new School(db, who)
const contracts = school.catalog().map((c) => c.contract)
let passed = 0,
  exact = 0
for (const r of trial.retrieval) {
  const evidence = memory.resolve(r.station)
  const out = evidence.state === 'known' ? evidence.value : null
  ensure(equal(out, r.resolved), 'exact recall drift')
  if (out === r.expected) exact++
}
for (const r of trial.procedural) {
  const { receipt } = dispatch(school, r.input, contracts)
  ensure(receipt && equal(receipt.output, r.carried), 'replay changed')
  if (equal(receipt.output, r.expected)) passed++
}
const ex = { contract: 'uppercase', description: 'Uppercase the entire input', source: 'host.oracle' }
for (const input of ['red', 'blue', 'sky', 'oak', 'fern'])
  new Practice(school).review(ex, input, input.toUpperCase())
const ambiguous = dispatch(school, 'prefix|leaf', [...contracts, 'uppercase'])
const outside = dispatch(school, true, contracts)
ensure(!ambiguous.receipt && ambiguous.route.state === 'ambiguous', 'guessed across matching shapes')
ensure(!outside.receipt && outside.route.state === 'incompatible', 'guessed outside domain')
console.log(
  JSON.stringify(
    {
      chain: 'verified',
      digest: agent.digest,
      events: agent.entries.length,
      exact,
      closedSet: passed,
      total: trial.procedural.length,
      overlap: ambiguous.route.state,
      unseenType: outside.route.state,
      recorded: trial.scores,
    },
    null,
    2,
  ),
)
db.close()
