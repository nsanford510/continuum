/** Postmortem repair. Replays the retrieval policy only. Never overwrites the original experiment. */
import { Store, Mind, ensure, canonical } from '../src/index.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const read = (name: string) =>
  JSON.parse(readFileSync(new URL('../evidence/' + name, import.meta.url), 'utf8'))
const original = read('agent.json'),
  expected = read('trial.json').digest
const stage = new Store(),
  fresh = new Store(),
  scope = { world: 'trial', agent: 'reader' }
stage.restore(scope, original, expected)
const m = new Mind(stage, scope)
for (const fact of m.all().filter((x) => x.kind === 'fact'))
  m.qualify(fact.id, ['marker', 'registry entry', 'station register'], 'host.station-field-policy.v1')
const updated = stage.pack(scope)
fresh.restore(scope, updated, updated.digest)
const n = new Mind(fresh, scope)
const probes = [
  'What is the population of Quartz?',
  'Which marker belongs to Quartz?',
  'How tall is Birch?',
  'Give me the marker for station Birch.',
  'Fetch the registry entry for Lyra.',
]
const rows = probes.map((query) => ({
  query,
  before: mapped(original, query),
  after: n.recall(query, { automatic: true }).hits.map((x) => x.key),
}))
function mapped(c: typeof original, q: string) {
  const d = new Store()
  d.restore(scope, c, expected)
  const result = new Mind(d, scope).recall(q, { automatic: true }).hits.map((x) => x.key)
  d.close()
  return result
}
ensure(
  rows[0].after.length === 0 &&
    rows[1].after[0] === 'Quartz' &&
    rows[2].after.length === 0 &&
    rows[3].after[0] === 'Birch' &&
    rows[4].after[0] === 'Lyra',
  'field regression',
)
console.log(JSON.stringify({ digest: updated.digest, rows }, null, 2))
if (process.argv[2]) writeFileSync(resolve(process.argv[2]), canonical(updated))
stage.close()
fresh.close()
