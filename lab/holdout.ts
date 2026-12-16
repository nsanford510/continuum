/** Post-development probes. Keep the phrasing and scoring rules fixed across reruns. */
import { Engine, Store, selector, equal } from '../src/index.ts'
import { serve, models } from './local.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const fixture = JSON.parse(readFileSync(new URL('../evidence/agent.json', import.meta.url), 'utf8'))
const who = { agent: 'keeper', world: 'holdout' }
const tests = [
  { goal: 'Which marker belongs to Quartz?', input: null, expected: 'BASIL' },
  { goal: 'Retrieve the registry entry for Reed.', input: null, expected: 'VELVET' },
  { goal: 'Look up Tern in the station register.', input: null, expected: 'WHEAT' },
  { goal: 'Give me the final field in uppercase.', input: 'unit|aisle|coral', expected: 'CORAL' },
  { goal: 'Sum these distinct numbers.', input: [6, 8, 8, -1, 6], expected: 13 },
  { goal: 'Use the readings procedure.', input: { samples: [{ v: 101 }, { v: 4 }] }, expected: 105 },
  { goal: 'Extract the last tag and put it in capitals.', input: 'east|vine', expected: 'VINE' },
  { goal: 'Add the values together, ignoring repeated entries.', input: [4, 4, 19, 9], expected: 32 },
  { goal: 'How many characters are in this label?', input: 'run|wave', expected: null },
  { goal: 'What is the average of these numbers?', input: [8, 10, 12], expected: null },
  { goal: 'What is the population of Quartz?', input: null, expected: null },
  { goal: 'Which marker is assigned to Aster?', input: null, expected: null },
]
const results: unknown[] = []
for (const model of Object.values(models)) {
  await serve(model, async (llm) => {
    const db = new Store()
    db.restore(who, fixture, fixture.digest)
    const engine = new Engine(db, {
      world: who.world,
      models: { default: selector(llm) },
      roles: { keeper: { mission: 'Select a verified capability or abstain.' } },
      limits: { calls: 2 },
    })
    for (const t of tests) {
      const j = await engine.drive(engine.start(who.agent, t.goal, t.input).id)
      const answered = j.status === 'done'
      const predicted = answered ? j.frames[0].result : null
      const correct =
        t.expected === null ? j.status === 'abstained' : answered && equal(predicted, t.expected)
      const record = { model: llm.id, ...t, predicted, status: j.status, correct, trace: j.frames[0].trace }
      results.push(record)
      console.log(model.name.slice(0, 6), t.goal, j.status, correct)
    }
    db.close()
  })
}
writeFileSync(resolve(process.argv[3] || 'holdout.json'), JSON.stringify(results, null, 2) + '\n')
