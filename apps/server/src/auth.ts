import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

export type Persona = {
  id: string
  label: string
  summary: string
  world: string
  agent: string
}

export type PublicPersona = Pick<Persona, 'id' | 'label' | 'summary'>

export type Session = {
  sid: string
  personaId: string
  world: string
  agent: string
  issuedAt: number
  expiresAt: number
}

// Host-owned synthetic identity directory. World and agent stay server-side; clients only select
// a synthetic persona ID and never supply world, agent, or owner overrides on data reads.
export const PERSONAS: readonly Persona[] = [
  {
    id: 'analyst',
    label: 'Ticket Analyst',
    summary: 'Succession, selection mismatch, stale grading, and open checks (synthetic demo)',
    world: 'demo',
    agent: 'analyst',
  },
  {
    id: 'lead',
    label: 'Delegation Lead',
    summary: 'Parent run with delegated work; omits child-agent events and payloads',
    world: 'lab',
    agent: 'lead',
  },
  {
    id: 'peer',
    label: 'Delegated Specialist',
    summary: 'Same world as Delegation Lead; verifies cross-owner run isolation',
    world: 'lab',
    agent: 'peer',
  },
  {
    id: 'auditor',
    label: 'Archive Keeper',
    summary: 'Check lifecycle states (leased, expired, cancelled, unresolved), withheld, and untracked runs',
    world: 'archive',
    agent: 'keeper',
  },
] as const

const personaMap = new Map<string, Persona>(PERSONAS.map((p) => [p.id, p]))

export const SESSION_COOKIE_NAME = 'continuum_session'
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

export function publicPersona(p: Persona): PublicPersona {
  return { id: p.id, label: p.label, summary: p.summary }
}

export function findPersona(personaId: unknown): Persona | undefined {
  if (typeof personaId !== 'string') return undefined
  return personaMap.get(personaId)
}

export function createSessionSecret(provided?: string): Buffer {
  if (provided) {
    const buf = Buffer.from(provided, 'utf8')
    if (buf.length < 32) {
      throw new Error('CONTINUUM_SESSION_SECRET must be at least 32 bytes')
    }
    return buf
  }
  return randomBytes(32)
}

function signPayload(encoded: string, secret: Buffer): string {
  return createHmac('sha256', secret).update(encoded).digest('base64url')
}

export function issueSessionToken(persona: Persona, secret: Buffer, now = Date.now()): string {
  const session: Session = {
    sid: randomUUID(),
    personaId: persona.id,
    world: persona.world,
    agent: persona.agent,
    issuedAt: now,
    expiresAt: now + SESSION_TTL_MS,
  }
  const encoded = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')
  const sig = signPayload(encoded, secret)
  return `${encoded}.${sig}`
}

export function verifySessionToken(token: string | undefined, secret: Buffer, now = Date.now()): Session | undefined {
  if (!token || token.length > 2048) return undefined
  const dot = token.indexOf('.')
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return undefined
  const encoded = token.slice(0, dot)
  const providedSig = token.slice(dot + 1)
  if (!encoded || !providedSig) return undefined

  const expectedSig = signPayload(encoded, secret)
  const a = Buffer.from(providedSig, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return undefined
  }
  if (!parsed || typeof parsed !== 'object') return undefined
  const candidate = parsed as Record<string, unknown>
  if (
    typeof candidate.sid !== 'string' ||
    typeof candidate.personaId !== 'string' ||
    typeof candidate.world !== 'string' ||
    typeof candidate.agent !== 'string' ||
    typeof candidate.issuedAt !== 'number' ||
    typeof candidate.expiresAt !== 'number'
  ) {
    return undefined
  }
  if (candidate.expiresAt <= now) return undefined
  const persona = personaMap.get(candidate.personaId)
  if (!persona || persona.world !== candidate.world || persona.agent !== candidate.agent) return undefined
  return candidate as Session
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const raw = part.slice(idx + 1).trim()
    if (!key) continue
    try {
      out[key] = decodeURIComponent(raw)
    } catch {
      out[key] = raw
    }
  }
  return out
}

export function serializeSessionCookie(token: string): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000)
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`
}

export function serializeClearedCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`
}
