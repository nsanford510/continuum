import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Store } from '../../../src/index.ts'
import { createSessionSecret } from './auth.ts'
import { seedSyntheticDatabase, startDelayedDemoRun } from './sandbox.ts'
import { createInterfaceServer } from './server.ts'

const { values } = parseArgs({
  options: {
    host: { type: 'string', default: process.env.HOST ?? '127.0.0.1' },
    port: { type: 'string', default: process.env.PORT ?? '4173' },
    db: { type: 'string', default: process.env.CONTINUUM_DB_PATH },
    'demo-loop': { type: 'boolean', default: process.env.CONTINUUM_DEMO_LOOP === '1' },
    help: { type: 'boolean' },
  },
})

if (values.help) {
  console.log('node apps/server/src/main.ts [--host 127.0.0.1] [--port 4173] [--db path.sqlite] [--demo-loop]')
  process.exit(0)
}

const port = Number(values.port)
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
  throw new Error('invalid port: ' + values.port)
}

let tempDir: string | undefined
let dbPath = values.db
if (!dbPath) {
  tempDir = mkdtempSync(join(tmpdir(), 'continuum-sandbox-'))
  dbPath = join(tempDir, 'synthetic.sqlite')
}

const db = new Store(dbPath)
await seedSyntheticDatabase(db)

const secret = createSessionSecret(process.env.CONTINUUM_SESSION_SECRET)
const webDir = resolve(import.meta.dirname, '../../web')
const server = createInterfaceServer({ db, secret, webDir })

let loopTimer: ReturnType<typeof setInterval> | undefined
let pendingTimers: Set<ReturnType<typeof setTimeout>> = new Set()

if (values['demo-loop']) {
  const triggerCycle = async () => {
    try {
      const { gradeDelayed } = await startDelayedDemoRun(db)
      const t = setTimeout(() => {
        pendingTimers.delete(t)
        try {
          gradeDelayed()
        } catch (err) {
          console.error('demo-loop delayed grade failed:', err)
        }
      }, 6000)
      pendingTimers.add(t)
    } catch (err) {
      console.error('demo-loop run failed:', err)
    }
  }
  await triggerCycle()
  loopTimer = setInterval(() => {
    void triggerCycle()
  }, 25_000)
}

await new Promise<void>((resolveListen) => {
  server.listen(port, values.host, () => resolveListen())
})

const address = server.address()
const boundPort = typeof address === 'object' && address ? address.port : port
console.log(`Continuum timeline interface (synthetic sandbox) listening at http://${values.host}:${boundPort}`)
console.log(`Disposable SQLite store: ${dbPath}`)
if (values['demo-loop']) {
  console.log('Host delayed-verdict demo loop enabled (6s verdict delay every 25s)')
}

let closing = false
function shutdown() {
  if (closing) return
  closing = true
  if (loopTimer) clearInterval(loopTimer)
  for (const t of pendingTimers) clearTimeout(t)
  pendingTimers.clear()
  server.close(() => {
    db.close()
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
