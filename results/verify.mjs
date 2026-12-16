/** Run from a full clone. Verify the original Git objects without checking them out. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const logs = join(root, 'results')
const original = join(root, 'docs', 'original')
const baseline = '4f4410f1b6f96104c1e45837827fd977e5f7a402'
const run = (cmd, args) => execFileSync(cmd, args, {
  cwd: root, windowsHide: true, timeout: 60000, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
})
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const files = Object.entries(JSON.parse(readFileSync(join(original, 'checksums.json'), 'utf8')).files)
assert.equal(files.length, 47)
let evidence = 0
for (const [name, digest] of files) {
  if (name.startsWith('continuum/')) {
    const path = name.slice('continuum/'.length)
    const bytes = run('git', ['cat-file', 'blob', baseline + ':' + path])
    assert.equal(hash(bytes), digest, name)
    if (path.startsWith('evidence/') || path === 'manifest.json') {
      const current = path === 'manifest.json' ? original : root
      assert.equal(hash(readFileSync(join(current, path))), digest, path)
      if (path.startsWith('evidence/')) evidence++
    }
  } else {
    const dir = name.startsWith('acceptance/') ? root : original
    assert.equal(hash(readFileSync(join(dir, name))), digest, name)
  }
}
console.log(files.length, 'supplied files and', evidence, 'current evidence files verified')

const tests = run(process.execPath, ['--test', '--test-reporter=spec', 'test/*.test.ts']).toString()
console.log(tests.trim().split('\n').slice(-8).join('\n'))
// PowerShell's combined stdout/stderr log redirect uses Windows newlines.
const text = buffer => buffer.toString('utf8').replaceAll('\r\n', '\n')
for (const name of ['audit', 'replay']) {
  const report = run(process.execPath, ['lab/' + name + '.ts'])
  const before = readFileSync(join(logs, 'baseline', name + '.log'))
  const after = readFileSync(join(logs, 'current', name + '.log'))
  assert.deepEqual(before, after)
  assert.equal(text(report), text(before))
  console.log(name, 'matches the baseline and current logs')
}
const demo = run(process.execPath, ['lab/demo.ts']).toString().trim().split('\n').map(line => JSON.parse(line))
assert.equal(demo.at(-1).data.deliveries, 1)
console.log('Scripted demo delivered once')
const trace = run(process.execPath, ['lab/turns.ts'])
assert.equal(text(trace), text(readFileSync(join(logs, 'current', 'turns.log'))))
const report = JSON.parse(run(process.execPath, ['lab/turns.ts', '--json']))
assert.equal(report.schema, 'learning-report/1')
assert.deepEqual([report.events.length, report.pending.length, report.missing, report.unexpected], [5, 4, [], []])
console.log('Four-turn handoff verified in text and JSON')
