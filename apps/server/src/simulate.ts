import { parseArgs } from 'node:util'
import { Store } from '../../../src/index.ts'
import { startDelayedDemoRun } from './sandbox.ts'

const { values } = parseArgs({
  options: {
    db: { type: 'string' },
    delayMs: { type: 'string', default: '5000' },
  },
})

if (!values.db) {
  console.error('Usage: node apps/server/src/simulate.ts --db /path/to/synthetic.sqlite [--delayMs 5000]')
  process.exit(1)
}

const delayMs = Number(values.delayMs)
if (!Number.isSafeInteger(delayMs) || delayMs < 0) {
  throw new Error('invalid delayMs')
}

const db = new Store(values.db)
try {
  const { runId, gradeDelayed } = await startDelayedDemoRun(db)
  console.log(`Started pending synthetic run ${runId}. Waiting ${delayMs}ms to publish delayed oracle verdict...`)
  await new Promise((r) => setTimeout(r, delayMs))
  gradeDelayed()
  console.log(`Published delayed oracle verdict for run ${runId} without modifying run revision.`)
} finally {
  db.close()
}
