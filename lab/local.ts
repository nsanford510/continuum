import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve, join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { OpenAIModel, ensure } from '../src/index.ts'
const dir = resolve(process.argv[2] || '.lab')
const server =
  process.env.LLAMA_SERVER ||
  join(dir, 'llama', process.platform === 'win32' ? 'llama-server.exe' : 'llama-server')
export const models = {
  teacher: {
    name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
    file: 'qwen.gguf',
    hash: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
  },
  receiver: {
    name: 'SmolLM2-360M-Instruct-Q8_0',
    file: 'smol.gguf',
    hash: '48ab3034d0dd401fbc721eb1df3217902fee7dab9078992d66431f09b7750201',
  },
}
export async function serve<T>(m: typeof models.teacher, fn: (llm: OpenAIModel) => Promise<T>) {
  const file = join(dir, m.file)
  ensure((await hashFile(file)) === m.hash, 'model hash mismatch')
  const reservation = createServer().listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const addr = reservation.address()
  ensure(addr && typeof addr !== 'string', 'no loopback port')
  const port = addr.port
  await new Promise<void>((r) => reservation.close(() => r()))
  const proc = spawn(
    server,
    [
      '-m',
      file,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-c',
      '4096',
      '-np',
      '1',
      '-t',
      '6',
      '-ngl',
      '0',
      '--no-warmup',
      '--seed',
      '101',
      '--alias',
      m.name,
    ],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
  )
  let diagnostics = ''
  proc.stderr.on('data', (b) => {
    diagnostics = (diagnostics + b.toString()).slice(-1600)
  })
  proc.on('error', (e) => {
    diagnostics += e.message
  })
  const base = 'http://127.0.0.1:' + port
  try {
    for (let n = 0; n < 300; n++) {
      if (proc.exitCode !== null || !proc.pid) throw Error('server unavailable ' + diagnostics)
      if (
        await fetch(base + '/health', { signal: AbortSignal.timeout(900) })
          .then((x) => x.ok)
          .catch(() => false)
      ) {
        return await fn(new OpenAIModel({ id: m.name, baseURL: base + '/v1', maxTokens: 120 }))
      }
      await pause(200)
    }
    throw Error('startup timed out ' + diagnostics)
  } finally {
    if (proc.pid && proc.exitCode === null) {
      const wait = once(proc, 'exit')
      proc.kill()
      await wait
    }
  }
}
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
async function hashFile(path: string) {
  const h = createHash('sha256')
  for await (const b of createReadStream(path)) h.update(b)
  return h.digest('hex')
}
