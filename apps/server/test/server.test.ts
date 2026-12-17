import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { Store } from '../../../src/index.ts'
import type { LearningTimeline } from '../../../src/index.ts'
import {
  PERSONAS,
  createSessionSecret,
  issueSessionToken,
  verifySessionToken,
} from '../src/auth.ts'
import { seedSyntheticDatabase, startDelayedDemoRun } from '../src/sandbox.ts'
import type { RunSummary } from '../src/sandbox.ts'
import { createInterfaceServer } from '../src/server.ts'

async function startTestServer(clock?: () => number) {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'continuum-server-test-'))
  const db = new Store(join(dir.path, 'test.sqlite'))
  await seedSyntheticDatabase(db)
  const secret = createSessionSecret('test-session-secret-0123456789abcdef')
  const webDir = resolve(import.meta.dirname, '../../web')
  const server = createInterfaceServer({ db, secret, webDir, clock })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`
  return {
    baseUrl,
    db,
    secret,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()))
      db.close()
      dir[Symbol.dispose]()
    },
  }
}

function cookieFromResponse(res: Response): string {
  const setCookie = res.headers.get('set-cookie')
  assert(setCookie, 'expected Set-Cookie header')
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /SameSite=Strict/i)
  return setCookie.split(';')[0]
}

async function signInAs(baseUrl: string, personaId: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personaId }),
  })
  assert.equal(res.status, 200)
  return cookieFromResponse(res)
}

test('session tokens reject tampering, expiry, and mismatched owner bindings', () => {
  const secret = createSessionSecret('unit-test-secret-0123456789abcdef0123')
  const persona = PERSONAS[0]
  const token = issueSessionToken(persona, secret, 1_000)
  assert.equal(verifySessionToken(token, secret, 1_500)?.agent, 'analyst')
  assert.equal(verifySessionToken(token + 'x', secret, 1_500), undefined)
  assert.equal(verifySessionToken(token, secret, 1_000 + 13 * 3600 * 1000), undefined)

  const [payloadB64, sig] = token.split('.')
  const tampered = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(payloadB64, 'base64url').toString()), agent: 'lead' }),
  ).toString('base64url')
  assert.equal(verifySessionToken(`${tampered}.${sig}`, secret, 1_500), undefined)
})

test('server enforces authentication, session-derived owner binding, and cross-owner isolation', async (t) => {
  const srv = await startTestServer()
  t.after(srv.close)

  // Unauthenticated reads must fail with 401
  assert.equal((await fetch(`${srv.baseUrl}/api/runs`)).status, 401)
  assert.equal((await fetch(`${srv.baseUrl}/api/runs/some-run/timeline`)).status, 401)

  // Attempting to pass world/agent/op during login is rejected
  const badLogin = await fetch(`${srv.baseUrl}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personaId: 'peer', world: 'lab', agent: 'lead' }),
  })
  assert.equal(badLogin.status, 400)

  // Sign in as lead and fetch delegated run
  const leadCookie = await signInAs(srv.baseUrl, 'lead')
  const leadRunsRes = await fetch(`${srv.baseUrl}/api/runs`, { headers: { Cookie: leadCookie } })
  assert.equal(leadRunsRes.status, 200)
  const leadRuns = (await leadRunsRes.json()) as { runs: RunSummary[] }
  assert.equal(leadRuns.runs.length, 1)
  const delegatedRunId = leadRuns.runs[0].run

  // Query overrides are rejected even when authenticated
  const overrideRes = await fetch(`${srv.baseUrl}/api/runs/${delegatedRunId}/timeline?agent=lead`, {
    headers: { Cookie: leadCookie },
  })
  assert.equal(overrideRes.status, 400)

  // Lead can read their own delegated timeline, and child events / private payloads are omitted
  const leadTlRes = await fetch(`${srv.baseUrl}/api/runs/${delegatedRunId}/timeline`, {
    headers: { Cookie: leadCookie },
  })
  assert.equal(leadTlRes.status, 200)
  const leadTl = (await leadTlRes.json()) as LearningTimeline
  assert.equal(leadTl.schema, 'learning-timeline/1')
  assert.equal(leadTl.coverage, 'complete')
  assert.deepEqual(
    leadTl.turns.map((x) => x.operation),
    ['delegate', 'join', 'answer'],
  )
  assert.doesNotMatch(JSON.stringify(leadTl), /peer|secret|Coordinate|Inspect|delegated summary|parent-input/)

  // Peer in the same 'lab' world cannot read lead's run (404)
  const peerCookie = await signInAs(srv.baseUrl, 'peer')
  const peerCrossRead = await fetch(`${srv.baseUrl}/api/runs/${delegatedRunId}/timeline`, {
    headers: { Cookie: peerCookie },
  })
  assert.equal(peerCrossRead.status, 404)

  // Cross-world analyst cannot read lead's run either (404)
  const analystCookie = await signInAs(srv.baseUrl, 'analyst')
  const crossWorldRead = await fetch(`${srv.baseUrl}/api/runs/${delegatedRunId}/timeline`, {
    headers: { Cookie: analystCookie },
  })
  assert.equal(crossWorldRead.status, 404)

  // Sign out clears access
  const signOutRes = await fetch(`${srv.baseUrl}/api/auth/session`, {
    method: 'DELETE',
    headers: { Cookie: analystCookie },
  })
  assert.equal(signOutRes.status, 200)
  assert.match(signOutRes.headers.get('set-cookie') ?? '', /Max-Age=0/)
})

test('synthetic sandbox exposes succession, wrong-question, stale, and check lifecycle timelines without leaks', async (t) => {
  const srv = await startTestServer()
  t.after(srv.close)

  const analystCookie = await signInAs(srv.baseUrl, 'analyst')
  const runsRes = await fetch(`${srv.baseUrl}/api/runs`, { headers: { Cookie: analystCookie } })
  const { runs } = (await runsRes.json()) as { runs: RunSummary[] }
  assert(runs.length >= 7)

  const timelines = await Promise.all(
    runs.map(async (r) => {
      const res = await fetch(`${srv.baseUrl}/api/runs/${r.run}/timeline`, {
        headers: { Cookie: analystCookie },
      })
      assert.equal(res.status, 200)
      return { summary: r, tl: (await res.json()) as LearningTimeline }
    }),
  )

  // No run leaks task strings, inputs, outputs, or refs
  const dump = JSON.stringify(timelines.map((x) => x.tl))
  assert.doesNotMatch(dump, /east\| moss|Station marker|Lowercase|AMBER|oracle-/)

  // Verify specific contract scenarios are genuinely present
  const suspended = timelines.find((x) =>
    x.tl.turns.some((turn) => turn.verdicts.some((v) => v.kind === 'grade' && v.verdict === 'conflict' && v.suspended)),
  )
  assert(suspended, 'expected suspended succession scenario')
  assert.equal(suspended.tl.status, 'abstained')
  assert(
    suspended.tl.turns.some(
      (turn) =>
        turn.disposition === 'candidate' &&
        turn.checks.some((c) => c.checker === 'grade-receipt/1' && c.state === 'completed') &&
        turn.checks.some((c) => c.checker === 'check-selection/1' && c.state === 'pending'),
    ),
  )

  const wrongQuestion = timelines.find((x) =>
    x.tl.turns.some(
      (turn) =>
        turn.verdicts.some((v) => v.kind === 'grade' && v.verdict === 'confirmed') &&
        turn.verdicts.some((v) => v.kind === 'selection' && v.verdict === 'conflict'),
    ),
  )
  assert(wrongQuestion, 'expected right-value-wrong-question scenario')
  assert.equal(wrongQuestion.tl.status, 'done')

  const stale = timelines.find((x) =>
    x.tl.turns.some((turn) => turn.verdicts.some((v) => v.stale === true && v.suspended === false)),
  )
  assert(stale, 'expected stale verdict scenario')

  const repeat = timelines.find(
    (x) =>
      x.tl.turns.some((turn) => turn.disposition === 'candidate') &&
      x.tl.turns.some((turn) => turn.disposition === 'repeat' && turn.reason === 'same_source'),
  )
  assert(repeat, 'expected repeat vs candidate scenario')

  // Archive keeper checks
  const auditorCookie = await signInAs(srv.baseUrl, 'auditor')
  const archiveRunsRes = await fetch(`${srv.baseUrl}/api/runs`, { headers: { Cookie: auditorCookie } })
  const { runs: archiveRuns } = (await archiveRunsRes.json()) as { runs: RunSummary[] }
  const archiveTls = await Promise.all(
    archiveRuns.map(async (r) =>
      (await (await fetch(`${srv.baseUrl}/api/runs/${r.run}/timeline`, { headers: { Cookie: auditorCookie } })).json()) as LearningTimeline,
    ),
  )

  const checkStates = new Set(archiveTls.flatMap((tl) => tl.turns.flatMap((turn) => turn.checks.map((c) => c.state))))
  assert(checkStates.has('expired'))
  assert(checkStates.has('unresolved'))
  assert(checkStates.has('leased'))
  assert(checkStates.has('cancelled'))
  assert(archiveTls.some((tl) => tl.coverage === 'untracked'))
  assert(archiveTls.some((tl) => tl.turns.some((turn) => turn.disposition === 'withheld')))
  assert(archiveTls.some((tl) => tl.turns.some((turn) => turn.checks.some((c) => c.checker === 'test-program/1'))))
})

test('delayed verdict updates the polled timeline without changing run revision', async (t) => {
  const srv = await startTestServer()
  t.after(srv.close)

  const analystCookie = await signInAs(srv.baseUrl, 'analyst')
  const { runId, gradeDelayed } = await startDelayedDemoRun(srv.db)

  const before = (await (
    await fetch(`${srv.baseUrl}/api/runs/${runId}/timeline`, { headers: { Cookie: analystCookie } })
  ).json()) as LearningTimeline
  assert.equal(before.status, 'abstained')
  assert.equal(before.turns[0].disposition, 'candidate')
  assert.equal(before.turns[0].verdicts.length, 0)

  gradeDelayed()

  const after = (await (
    await fetch(`${srv.baseUrl}/api/runs/${runId}/timeline`, { headers: { Cookie: analystCookie } })
  ).json()) as LearningTimeline
  assert.equal(after.revision, before.revision)
  assert.equal(after.turns[0].disposition, 'candidate')
  assert.equal(after.turns[0].verdicts[0].verdict, 'conflict')
  assert.equal(after.turns[0].verdicts[0].suspended, true)
})

test('static server blocks traversal, internal files, and enforces security headers', async (t) => {
  const srv = await startTestServer()
  t.after(srv.close)

  const indexRes = await fetch(`${srv.baseUrl}/`)
  assert.equal(indexRes.status, 200)
  assert.equal(indexRes.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(indexRes.headers.get('x-frame-options'), 'DENY')
  assert.match(indexRes.headers.get('content-security-policy') ?? '', /default-src 'self'/)

  assert.equal((await fetch(`${srv.baseUrl}/../../package.json`)).status, 404)
  assert.equal((await fetch(`${srv.baseUrl}/package.json`)).status, 404)
  assert.equal((await fetch(`${srv.baseUrl}/test/web.test.mjs`)).status, 404)
  assert.equal((await fetch(`${srv.baseUrl}/api/cli`, { method: 'POST' })).status, 404)
})
