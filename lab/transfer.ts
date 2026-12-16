import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { Store, Engine, OpenAIModel, School, Mind, equal, canonical } from '../src/index.ts'
import type { Value, Pair, Model, Context, Program, Capsule } from '../src/index.ts'
import { serve, models } from './local.ts'
const output = resolve(process.argv[3] || '.trial')
mkdirSync(output, { recursive: true })
const facts = [
  ['Nacre', 'UMBER'],
  ['Ibis', 'GLASS'],
  ['Lyra', 'MINT'],
  ['Orbit', 'COPPER'],
  ['Birch', 'CLOUD'],
  ['Quartz', 'BASIL'],
  ['Moss', 'DENIM'],
  ['Tern', 'WHEAT'],
  ['Mica', 'PLUM'],
  ['Indigo', 'SAND'],
  ['Reed', 'VELVET'],
  ['Thyme', 'ONYX'],
]
const pairs = (rows: [Value, Value][]): Pair[] => rows.map(([input, expected]) => ({ input, expected }))
const suites = {
  badge: {
    rule: 'Use the final pipe-delimited field, converted to uppercase.',
    train: pairs([
      ['red|fly', 'FLY'],
      ['oak|green', 'GREEN'],
      ['a|b|fern', 'FERN'],
      ['k|Sea', 'SEA'],
    ]),
    sealed: pairs([
      ['red|oak|Sun', 'SUN'],
      ['sky|pine', 'PINE'],
      ['b|Q', 'Q'],
    ]),
    test: pairs([
      ['a|blue|moss', 'MOSS'],
      ['oak|kIte', 'KITE'],
      ['one|two|three|otter', 'OTTER'],
      ['p|Lark', 'LARK'],
    ]),
  },
  total: {
    rule: 'Sum the distinct numbers only. Count duplicates once.',
    train: pairs([
      [[4, 6, 4], 10],
      [[8, 2, 2], 10],
      [[7, 5, 6, 7], 18],
      [[1, 1, 1], 1],
    ]),
    sealed: pairs([
      [[2, 2, 9], 11],
      [[8, 8, 3, 4], 15],
      [[1, 2, 3], 6],
    ]),
    test: pairs([
      [[3, 4, 3, 4, 5], 12],
      [[7, 7, 7, 8], 15],
      [[0, -1, 5, -1], 4],
      [[12, 12, 9, 4], 25],
    ]),
  },
  readings: {
    rule: 'Sum all v fields in the samples array.',
    train: pairs([
      [{ samples: [{ v: 2 }, { v: 3 }] }, 5],
      [{ samples: [{ v: 1 }, { v: 6 }] }, 7],
      [{ samples: [{ v: 4 }, { v: 7 }] }, 11],
      [{ samples: [{ v: -2 }, { v: 9 }, { v: 6 }] }, 13],
    ]),
    sealed: pairs([
      [{ samples: [{ v: 1 }, { v: 3 }] }, 4],
      [{ samples: [{ v: 10 }] }, 10],
      [{ samples: [{ v: 6 }, { v: 8 }] }, 14],
    ]),
    test: pairs([
      [{ samples: [{ v: 9 }, { v: 6 }, { v: 1 }] }, 16],
      [{ samples: [{ v: 0 }, { v: 13 }] }, 13],
      [{ samples: [{ v: -4 }, { v: 9 }] }, 5],
      [{ samples: [{ v: 8 }, { v: 8 }, { v: 3 }] }, 19],
    ]),
  },
}
type Contract = keyof typeof suites
const contracts = Object.keys(suites) as Contract[]
const who = { world: 'bench', agent: 'keeper' }
const format = {
  type: 'json_schema',
  json_schema: {
    name: 'reply',
    strict: true,
    schema: {
      type: 'object',
      properties: { value: { type: 'string' } },
      required: ['value'],
      additionalProperties: false,
    },
  },
}
async function answer(llm: OpenAIModel, query: string, signal: AbortSignal): Promise<string> {
  const out = (await llm.complete(
    [
      {
        role: 'system',
        content:
          'Return a JSON object with the answer in value. Use only the exact requested answer. No explanations.',
      },
      { role: 'user', content: query },
    ],
    signal,
    format,
  )) as { value: string }
  return out.value.trim()
}
function agent(db: Store, llm: OpenAIModel, phase: 'encode' | 'recall' | 'reason') {
  const model: Model = {
    id: llm.id,
    async decide(ctx: Context, signal) {
      const prior = ctx.memories.hits.map((r) => r.text).join('\n')
      const question =
        phase === 'reason'
          ? ctx.goal + '\nInput: ' + canonical(ctx.input)
          : 'Records:\n' + (prior || '(empty)') + '\n' + ctx.goal
      return { op: 'answer', value: await answer(llm, question, signal) }
    },
  }
  return new Engine(db, {
    world: who.world,
    roles: { keeper: { mission: 'Preserve the laboratory registry.' } },
    models: { default: model },
    limits: { calls: 2 },
  })
}
async function run(engine: Engine, goal: string, input: Value = null) {
  const { id } = engine.start('keeper', goal, input)
  const job = await engine.drive(id)
  const ctx = engine.journal(id).find((e) => e.kind === 'reserved').detail[0]
  return {
    answer: job.status === 'done' ? String(job.frames[0].result) : '[abstained]',
    evidence: ctx.used.length,
  }
}
const question = (k: string) =>
  'What is the marker for station ' + k + '? Return only the uppercase marker. If unknown, return UNKNOWN.'
const capPath = join(output, 'agent.json')
const teacher: any[] = [],
  proposals: any[] = [],
  retrieval: any[] = [],
  procedural: any[] = []
const started = new Date().toISOString()
const digest = await serve(models.teacher, async (llm) => {
  const db = new Store(),
    mind = new Mind(db, who),
    school = new School(db, who)
  const e = agent(db, llm, 'encode')
  for (const [station, marker] of facts) {
    const r = await run(
      e,
      'Record: station ' + station + ' has marker ' + marker + '. Extract only this uppercase marker.',
    )
    const accepted = r.answer === marker
    teacher.push({ station, expected: marker, ...r, accepted })
    if (accepted)
      mind.observe({
        key: station,
        kind: 'fact',
        value: r.answer,
        text: 'Station ' + station + ' has marker ' + r.answer + '.',
        source: 'fixture.confirmed.' + llm.id,
      })
  }
  console.log('Teacher verified', teacher.filter((v) => v.accepted).length, 'of', facts.length)
  for (const k of contracts) {
    const suite = suites[k]
    school.teach(k, 'train', suite.train, 'fixture.train')
    const prompt =
      'Write a JSON pipeline to transform inputs to outputs. Return the pipeline as JSON text in value. Examples of operations: [["split","-"],["at",-1],["lower"]] or [["get","items"],["map",[["get","x"]]],["sum"]] or [["unique"],["sum"]]. Use upper for uppercase. Task: ' +
      suite.rule +
      '\nExamples: ' +
      canonical(suite.train)
    const response = await answer(llm, prompt, AbortSignal.timeout(30000)).catch(() => '[abstained]')
    let candidate: string | undefined
    try {
      candidate = school.propose(k, JSON.parse(response) as Program, llm.id).id
    } catch {}
    school.teach(k, 'sealed', suite.sealed, 'fixture.sealed')
    const trial = candidate ? school.evaluate(k, suite.rule, candidate) : null
    const verdict = trial?.status === 'promoted' ? trial : school.evaluate(k, suite.rule)
    proposals.push({
      contract: k,
      modelOutput: response,
      candidate: !!candidate,
      modelGrade: trial?.reason ?? 'invalid program',
      outcome: verdict,
    })
    console.log(k, verdict.status, verdict.skill?.source, canonical(verdict.skill?.program ?? null))
  }
  const capsule = db.pack(who)
  writeFileSync(capPath, canonical(capsule))
  db.close()
  return capsule.digest
})
await serve(models.receiver, async (llm) => {
  const cold = new Store(),
    warm = new Store()
  warm.restore(who, JSON.parse(readFileSync(capPath, 'utf8')) as Capsule, digest)
  const a = agent(cold, llm, 'recall'),
    b = agent(warm, llm, 'recall')
  for (const [station, expected] of facts) {
    const q = question(station)
    const without = await run(a, q),
      withMemory = await run(b, q)
    const exact = b.mind('keeper').resolve(station)
    retrieval.push({
      station,
      expected,
      cold: without.answer,
      warm: withMemory.answer,
      evidence: withMemory.evidence,
      resolved: exact.state === 'known' ? exact.value : null,
    })
  }
  const reason = agent(cold, llm, 'reason'),
    school = b.school('keeper')
  const alternate = {
    badge: 'What is the capitalized tag after the last vertical bar?',
    total: 'Remove repeated integers and add up what remains.',
    readings: 'What do the measurements under samples add up to?',
  }
  const routeSchema = {
    type: 'json_schema',
    json_schema: {
      name: 'route',
      strict: true,
      schema: {
        type: 'object',
        properties: { value: { type: 'string', enum: [...contracts, 'skip'] } },
        required: ['value'],
        additionalProperties: false,
      },
    },
  }
  for (const k of contracts) {
    const suite = suites[k]
    for (const { input, expected } of suite.test) {
      const zero = await run(reason, suite.rule + ' Return only the result.', input)
      const few = await run(
        reason,
        suite.rule + ' Examples: ' + canonical(suite.train) + ' Return only the result.',
        input,
      )
      const skill = school.current(k)
      const carried = skill ? school.apply(k, input).output : null
      const catalog = school.catalog().map((c) => c.contract + ' = ' + c.description)
      for (let i = 0; i < procedural.length % 3; i++) catalog.push(catalog.shift()!)
      const route = (await llm
        .complete(
          [
            {
              role: 'system',
              content:
                'Choose the matching tool name for the user. Return its name in value. If none fits return skip.',
            },
            {
              role: 'user',
              content: catalog.join('\n') + '\n' + alternate[k] + '\nInput: ' + canonical(input),
            },
          ],
          AbortSignal.timeout(30000),
          routeSchema,
        )
        .catch(() => ({ value: 'skip' }))) as { value: string }
      let routed: Value = null
      try {
        if (route.value !== 'skip') routed = school.apply(route.value, input).output
      } catch {}
      procedural.push({
        contract: k,
        input,
        expected,
        zero: zero.answer,
        few: few.answer,
        carried,
        passed: equal(carried, expected),
        choice: route.value,
        routed,
        routedPass: equal(routed, expected),
      })
    }
  }
  cold.close()
  warm.close()
})
const scores = {
  teacher: teacher.filter((r) => r.accepted).length,
  cold: retrieval.filter((r) => r.cold === r.expected).length,
  warm: retrieval.filter((r) => r.warm === r.expected).length,
  resolved: retrieval.filter((r) => r.resolved === r.expected).length,
  routed: procedural.filter((r) => r.routedPass).length,
  direct: procedural.filter((r) => r.zero === String(r.expected)).length,
  examples: procedural.filter((r) => r.few === String(r.expected)).length,
  carried: procedural.filter((r) => r.passed).length,
  facts: facts.length,
  problems: procedural.length,
}
const report = {
  started,
  finished: new Date().toISOString(),
  models,
  digest,
  scores,
  teacher,
  proposals,
  retrieval,
  procedural,
  suites,
}
writeFileSync(join(output, 'trial.json'), JSON.stringify(report, null, 2) + '\n')
console.log('Transfer', scores)
