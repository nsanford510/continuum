import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { extname, relative, resolve } from 'node:path'
import type { Engine, LearningTimeline, Store } from '../../../src/index.ts'
import {
  PERSONAS,
  SESSION_COOKIE_NAME,
  findPersona,
  issueSessionToken,
  parseCookies,
  publicPersona,
  serializeClearedCookie,
  serializeSessionCookie,
  verifySessionToken,
} from './auth.ts'
import type { Session } from './auth.ts'
import { createWorldEngines, listRunsForOwner } from './sandbox.ts'

export type ServerConfig = {
  db: Store
  secret: Buffer
  webDir: string
  clock?: () => number
  engines?: Record<string, Engine>
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

const BASE_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
}

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string | string[]> = {}) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(payload)
}

async function readJsonBody(req: IncomingMessage, maxBytes = 4096): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) throw new HttpError(413, 'request body too large')
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'invalid JSON body')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'JSON object body required')
  }
  return parsed as Record<string, unknown>
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function verifySameOriginIfPresent(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (!origin) return true
  const host = req.headers.host
  if (!host) return false
  try {
    const parsed = new URL(origin)
    return parsed.host === host
  } catch {
    return false
  }
}

function hasForbiddenOverrideParams(url: URL): boolean {
  return url.searchParams.has('agent') || url.searchParams.has('world') || url.searchParams.has('op') || url.searchParams.has('owner')
}

function validateRunId(raw: string): string | undefined {
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(raw)) return undefined
  return raw
}

function resolveSafeStaticPath(webRoot: string, pathname: string): string | undefined {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return undefined
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return undefined
  const relPath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const segments = relPath.split('/')
  if (segments.some((s) => !s || s === '.' || s === '..' || s.startsWith('.'))) return undefined
  if (segments[0] === 'test' || segments[0] === 'package.json') return undefined
  const full = resolve(webRoot, relPath)
  const rel = relative(webRoot, full)
  if (!rel || rel.startsWith('..')) return undefined
  const ext = extname(full)
  if (!Object.hasOwn(MIME_TYPES, ext)) return undefined
  return full
}

export function createInterfaceServer(config: ServerConfig): Server {
  const { db, secret } = config
  const webRoot = resolve(config.webDir)
  const clock = config.clock ?? Date.now
  const engines = config.engines ?? createWorldEngines(db)

  function authenticate(req: IncomingMessage): Session | undefined {
    const cookies = parseCookies(req.headers.cookie)
    return verifySessionToken(cookies[SESSION_COOKIE_NAME], secret, clock())
  }

  return createServer(async (req, res) => {
    try {
      const method = req.method ?? 'GET'
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = url.pathname

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, mode: 'synthetic-sandbox', schema: 'learning-timeline/1' })
        return
      }

      if (pathname === '/api/auth/session') {
        if (method === 'GET') {
          const session = authenticate(req)
          const persona = session ? findPersona(session.personaId) : undefined
          sendJson(res, 200, {
            authenticated: Boolean(session && persona),
            persona: persona ? publicPersona(persona) : null,
            personas: PERSONAS.map(publicPersona),
          })
          return
        }
        if (method === 'POST') {
          if (!verifySameOriginIfPresent(req)) {
            sendJson(res, 403, { error: 'cross-origin session mutation rejected' })
            return
          }
          const body = await readJsonBody(req)
          if ('world' in body || 'agent' in body || 'owner' in body || 'op' in body) {
            sendJson(res, 400, { error: 'world and agent are bound server-side' })
            return
          }
          const persona = findPersona(body.personaId)
          if (!persona) {
            sendJson(res, 400, { error: 'unknown synthetic persona' })
            return
          }
          const token = issueSessionToken(persona, secret, clock())
          sendJson(
            res,
            200,
            { authenticated: true, persona: publicPersona(persona) },
            { 'Set-Cookie': serializeSessionCookie(token) },
          )
          return
        }
        if (method === 'DELETE') {
          if (!verifySameOriginIfPresent(req)) {
            sendJson(res, 403, { error: 'cross-origin session mutation rejected' })
            return
          }
          sendJson(res, 200, { authenticated: false, persona: null }, { 'Set-Cookie': serializeClearedCookie() })
          return
        }
        sendJson(res, 405, { error: 'method not allowed' })
        return
      }

      if (pathname === '/api/runs') {
        if (method !== 'GET') {
          sendJson(res, 405, { error: 'method not allowed' })
          return
        }
        const session = authenticate(req)
        if (!session) {
          sendJson(res, 401, { error: 'authentication required' })
          return
        }
        if (hasForbiddenOverrideParams(url)) {
          sendJson(res, 400, { error: 'owner is derived from session' })
          return
        }
        const engine = engines[session.world]
        if (!engine) {
          sendJson(res, 403, { error: 'world unavailable' })
          return
        }
        const runs = listRunsForOwner(db, engine, session.world, session.agent)
        sendJson(res, 200, { schema: 'continuum-runs/1', runs })
        return
      }

      const timelineMatch = pathname.match(/^\/api\/runs\/([^/]+)\/timeline$/)
      if (timelineMatch) {
        if (method !== 'GET') {
          sendJson(res, 405, { error: 'method not allowed' })
          return
        }
        const session = authenticate(req)
        if (!session) {
          sendJson(res, 401, { error: 'authentication required' })
          return
        }
        if (hasForbiddenOverrideParams(url)) {
          sendJson(res, 400, { error: 'owner is derived from session' })
          return
        }
        let decodedRunId: string
        try {
          decodedRunId = decodeURIComponent(timelineMatch[1])
        } catch {
          sendJson(res, 400, { error: 'invalid run identifier' })
          return
        }
        const runId = validateRunId(decodedRunId)
        if (!runId) {
          sendJson(res, 400, { error: 'invalid run identifier' })
          return
        }
        const engine = engines[session.world]
        if (!engine) {
          sendJson(res, 404, { error: 'run not found' })
          return
        }
        let timeline: LearningTimeline
        try {
          timeline = engine.timeline(session.agent, runId)
        } catch (err) {
          if (err instanceof Error && err.message === 'unknown run') {
            sendJson(res, 404, { error: 'run not found' })
            return
          }
          throw err
        }
        sendJson(res, 200, timeline)
        return
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not found' })
        return
      }

      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'method not allowed' })
        return
      }

      const filePath = resolveSafeStaticPath(webRoot, pathname)
      if (!filePath) {
        res.writeHead(404, { ...BASE_SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
        return
      }
      let content: Buffer
      try {
        content = await readFile(filePath)
      } catch {
        res.writeHead(404, { ...BASE_SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
        return
      }
      res.writeHead(200, {
        ...BASE_SECURITY_HEADERS,
        'Content-Type': MIME_TYPES[extname(filePath)],
        'Cache-Control': 'no-cache',
      })
      res.end(method === 'HEAD' ? undefined : content)
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message })
        return
      }
      sendJson(res, 500, { error: 'internal server error' })
    }
  })
}
