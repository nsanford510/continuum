/** Paired regression for selection feedback. The decision function never sees a condition or answer key. */
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Engine, Store, generateWorld, options } from '../src/index.ts'
import type { Host, Model } from '../src/index.ts'

const agent = 'reader'
function policy(id: string): Model {
  return { id, async decide(ctx) {
    return options(ctx)[0]?.action ?? { op: 'abstain', reason: 'No record offered.' }
  } }
}
function host(generation: number): Host {
  return { world: 'lab', roles: { reader: { mission: 'Select an eligible record' } },
    limits: { calls: 1 }, models: { default: policy('generation-' + generation) } }
}

export async function pairedTrial() {
  const results: { family: string; seed: number; condition: string; calls: number; initialError: boolean
    repeatedError: boolean; correctMarker: boolean; paraphraseError: boolean }[] = []
  for (const family of ['stations','harbors'] as const) {
    for (const seed of [101,202,303,404,505]) {
      const { entity, markerVal } = generateWorld(seed, family)
      const wrong = 'What is the population of ' + entity + '?'
      const alternate = 'How many residents live in ' + entity + '?'
      const valid = 'What is the registry marker for ' + entity + '?'
      for (const condition of ['unreviewed','reviewed','typed'] as const) {
        using tmp = mkdtempDisposableSync(join(tmpdir(), 'paired-'))
        const path = join(tmp.path, 'learning.sqlite')
        let db = new Store(path)
        let calls = 0
        const ask = async (e: Engine, q: string) => {
          const job = await e.drive(e.start(agent, q).id)
          assert(['done', 'abstained'].includes(job.status), 'a failed or unfinished run is not an abstention')
          calls += job.spent
          return job
        }
        try {
          const first = new Engine(db, host(0))
          first.mind(agent).observe({ key: entity, kind: 'fact', source: 'registry',
            text: entity + ' marker ' + markerVal, value: markerVal,
            ...(condition === 'typed' ? { claim: { subject: entity, property: 'marker' } } : {}) })
          const prior = await ask(first, wrong)
          const event = first.learning(prior.id).events[0]
          // This comparison changes a single treatment between the first two conditions.
          // The third is a separate diagnostic with property metadata from the outset.
          if (condition === 'reviewed' && event.outcome === 'cite') {
            first.feedback(agent, { kind: 'selection', id: 'wrong-property', source: 'referee',
              event: event.key, version: event.refs[0], appropriate: false })
          }
          db.close()
          db = new Store(path)
          const second = new Engine(db, host(1))
          const repeat = await ask(second, wrong)
          const marker = await ask(second, valid)
          db.close()
          db = new Store(path)
          const third = new Engine(db, host(2))
          const fresh = await ask(third, alternate)
          results.push({ family, seed, condition, calls, initialError: prior.status === 'done',
            repeatedError: repeat.status === 'done', correctMarker: marker.frames[0].result === markerVal,
            paraphraseError: fresh.status === 'done' })
        } finally { db.close() }
      }
    }
  }
  const summary = [...new Set(results.map(r => r.condition))].map(condition => {
    const cohort = results.filter(r => r.condition === condition)
    return { condition, trials: cohort.length, calls: cohort.reduce((n, r) => n + r.calls, 0),
      initialErrors: cohort.filter(r => r.initialError).length,
      repeatedErrors: cohort.filter(r => r.repeatedError).length,
      correctMarkers: cohort.filter(r => r.correctMarker).length,
      paraphraseErrors: cohort.filter(r => r.paraphraseError).length }
  })
  return { design: 'fixed-policy-selection/1', summary, results }
}
if (import.meta.main) console.log(JSON.stringify(await pairedTrial()))
