/** Offline audit of published measurements. No inference, network, keys or outside state. */
import { readFileSync } from 'node:fs'
import { verifyCapsule, Store, Mind, School, dispatch, equal, ensure } from '../src/index.ts'
const read = (name: string) =>
  JSON.parse(readFileSync(new URL('../evidence/' + name, import.meta.url), 'utf8'))
const result: Record<string, unknown> = {}
for (const name of ['first-capsule', 'agent', 'qualified']) {
  const data = read(name + '.json')
  verifyCapsule(data)
  const db = new Store(),
    who = { world: 'check', agent: 'keeper' }
  db.restore(who, data, data.digest)
  const mind = new Mind(db, who),
    facts = mind.all().filter((m) => m.kind === 'fact' && m.status === 'active')
  result[name] = {
    digest: data.digest,
    activeFacts: facts.length,
    skills: new School(db, who).catalog().length,
  }
  if (name === 'qualified') {
    ensure(
      !mind.recall('What is the population of Quartz?', { automatic: true }).hits.length,
      'bad qualification',
    )
    ensure(
      mind.recall('marker for Quartz', { automatic: true }).hits[0].key === 'Quartz',
      'missing qualified memory',
    )
  }
  db.close()
}
const trial = read('trial.json')
const db = new Store(),
  who = { world: 'trial', agent: 'receiver' }
db.restore(who, read('agent.json'), trial.digest)
const school = new School(db, who),
  allowed = school.catalog().map((s) => s.contract)
const score = (rows: any[], fn: (r: any) => boolean) => rows.filter(fn).length
const replay = score(trial.procedural, (r) =>
  equal(dispatch(school, r.input, allowed).receipt?.output ?? null, r.expected),
)
const raw = {
  teacher: score(trial.teacher, (r) => r.answer === r.expected),
  cold: score(trial.retrieval, (r) => r.cold === r.expected),
  warm: score(trial.retrieval, (r) => r.warm === r.expected),
  resolved: score(trial.retrieval, (r) => r.resolved === r.expected),
  direct: score(trial.procedural, (r) => r.zero === String(r.expected)),
  examples: score(trial.procedural, (r) => r.few === String(r.expected)),
  routed: score(trial.procedural, (r) => equal(r.routed, r.expected)),
  carried: score(trial.procedural, (r) => equal(r.carried, r.expected)),
  facts: trial.retrieval.length,
  problems: trial.procedural.length,
}
ensure(equal(raw, trial.scores), 'reported scores diverged')
result.transfer = { ...raw, replayedClosedSet: replay }
db.close()
for (const phase of ['native-initial', 'native', 'select-initial', 'select', 'holdout']) {
  const rows = read(phase + '.json')
  result[phase] = [...new Set(rows.map((x: any) => x.model))].map((model) => {
    const group = rows.filter((r: any) => r.model === model)
    const absent = (x: any) => x.expected == null
    const count = score(group, (x) =>
      absent(x)
        ? x.status === 'abstained'
        : x.status === 'done' && equal(phase === 'holdout' ? x.predicted : x.actual, x.expected),
    )
    ensure(count === score(group, (x) => x.correct), 'stored mark mismatch')
    return {
      model,
      total: group.length,
      correct: count,
      unanswerable: score(group, absent),
      falseAnswers: score(group, (x) => absent(x) && x.status === 'done'),
    }
  })
}
console.log(JSON.stringify(result, null, 2))
