// Optional reproducible, local two-model trial. Downloads only public artifacts with pinned hashes.
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, renameSync, createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2] || '.lab'
mkdirSync(dir, { recursive: true })
const parts = [
  [
    'qwen.gguf',
    'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
  ],
  [
    'smol.gguf',
    'https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF/resolve/593b5a2e04c8f3e4ee880263f93e0bd2901ad47f/smollm2-360m-instruct-q8_0.gguf',
    '48ab3034d0dd401fbc721eb1df3217902fee7dab9078992d66431f09b7750201',
  ],
]
if (process.platform === 'win32' && process.arch === 'x64')
  parts.push([
    'llama.zip',
    'https://github.com/ggml-org/llama.cpp/releases/download/b13385/llama-b13385-bin-win-cpu-x64.zip',
    '151375d72b371fdc4b8eb3c888eae307a38db0a0e37b75c33dfb552edd80ff59',
  ])
await Promise.all(
  parts.map(async ([name, url, hash]) => {
    const file = join(dir, name),
      part = file + '.part'
    try {
      if (!existsSync(file)) {
        const r = await fetch(url, { signal: AbortSignal.timeout(360000) })
        if (!r.ok) throw Error('HTTP ' + r.status)
        await pipeline(r.body, createWriteStream(part))
      }
      const h = createHash('sha256')
      for await (const chunk of createReadStream(existsSync(file) ? file : part)) h.update(chunk)
      if (h.digest('hex') !== hash) throw Error('Digest mismatch')
      if (!existsSync(file)) renameSync(part, file)
      console.log('Verified', name)
    } catch (e) {
      process.exitCode = 1
      console.error(name, e.message, e.cause?.code ?? '')
    }
  }),
)
