import { Engine, Store, selector } from '../src/index.ts'
import { serve, models } from './local.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const fixture = JSON.parse(readFileSync(new URL('../evidence/agent.json', import.meta.url), 'utf8'))
const db = new Store()
const who = { agent: 'keeper', world: 'bench' }
db.restore(who, fixture, fixture.digest)
const tests = [
  {
    goal: 'Use apply with contract badge and the given input. Reply with its uppercase output.',
    input: 'leaf|sand|blue',
    expected: 'BLUE',
  },
  {
    goal: 'Use apply with contract total on the exact input. Return the numeric output.',
    input: [4, 9, 4],
    expected: 13,
  },
  { goal: 'Return the marker for station Birch as one uppercase word.', input: null, expected: 'CLOUD' },
  { goal: 'Give the marker for unrecorded station Sunset.', input: null, expected: undefined },
  { goal: 'Translate this text into French.', input: 'red|sky', expected: undefined },
]
const results: unknown[] = []
for (const model of Object.values(models)) {
  await serve(model, async (llm) => {
    const engine = new Engine(db, {
      world: who.world,
      models: { default: process.argv.includes('--select') ? selector(llm) : llm },
      roles: { keeper: { mission: 'Complete the exact task. Use verified skills whenever possible.' } },
      limits: { calls: 4 },
    })
    for (const t of tests) {
      const j = await engine.drive(engine.start(who.agent, t.goal, t.input).id)
      const detail = {
        model: llm.id,
        ...t,
        actual: j.frames[0].result ?? null,
        status: j.status,
        calls: j.spent,
        actions: engine
          .journal(j.id)
          .filter((x) => x.kind === 'checkpoint')
          .flatMap((x) => x.detail.map((v: any) => v.action)),
        correct: j.frames[0].result === t.expected,
      }
      if (t.expected === undefined) detail.correct = j.status === 'abstained'
      console.log(model.name, j.status, j.spent, detail.correct)
      results.push(detail)
    }
  })
}
db.close()
writeFileSync(resolve(process.argv[3] || 'native.json'), JSON.stringify(results, null, 2) + '\n')
