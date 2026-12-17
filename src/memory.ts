import { canonical, ensure, ident, sha, size, str, terms, uid, scopeKey, Store } from './store.ts'
import type { Patch, Scope, Value } from './store.ts'
import { blocked } from './lineage.ts'

export type Kind = 'fact' | 'preference' | 'failure' | 'episode' | 'procedure' | 'relation' | 'note'
export type Vector = { space: string; values: number[] }
export type ClaimMeta = {
  ref?: string
  subject: string
  property: string
  boundary?: string
  asOf?: string
  unit?: string
}
export type ClaimQuery = {
  subject: string
  property: string
  boundary?: string
  asOf?: string
}
export type SlotResolution =
  | {
      property: string
      status: 'known'
      value: Value
      evidence: string[]
      memoryId: string
      boundary?: string
      asOf?: string
      unit?: string
    }
  | {
      property: string
      status: 'unknown'
      boundary?: string
      asOf?: string
    }
  | {
      property: string
      status: 'clarify'
      askFor: 'boundary' | 'asOf'
      alternatives: string[]
      boundary?: string
      asOf?: string
    }
  | {
      property: string
      status: 'disputed'
      evidence: string[]
      boundary?: string
      asOf?: string
    }
export type Observation = {
  key: string
  text: string
  kind: Kind
  source: string
  aliases?: string[]
  expires?: number
  requiresAny?: string[]
  depends?: string[]
  vector?: Vector
  confidence?: number
  value?: Value
  claim?: ClaimMeta
}
export type Memory = Observation & {
  id: string
  at: number
  status: 'active' | 'disputed' | 'superseded' | 'retired'
  prior: string[]
  useful: number
  unhelpful: number
}
export type Match = {
  id: string
  key: string
  kind: Kind
  text: string
  source: string
  at: number
  score: number
  provisional: boolean
}
export type Recall = { hits: Match[]; conflicts: string[]; bytes: number }
const encode = (m: Memory) => [m.key, ...(m.aliases || []), ...(m.requiresAny || []), m.text].join(' ')
function covers(query: string[], phrase: string) {
  const anchor = terms(phrase)
  return anchor.length > 0 && anchor.every((word) => query.includes(word))
}
function checkGates(gates: string[]) {
  ensure(
    Array.isArray(gates) && gates.length <= 12 && gates.every((s) => str(s, 80) && terms(s).length),
    'invalid retrieval conditions',
  )
}
const patch = (m: Memory): Patch => ({
  table: 'memory',
  id: m.id,
  value: m,
  tokens: ['active', 'disputed'].includes(m.status) ? encode(m) : undefined,
})
function checkVector(v: Vector) {
  ident(v.space)
  ensure(
    v.values.length > 0 &&
      v.values.length <= 4096 &&
      v.values.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6),
    'invalid embedding',
  )
}
function cosine(x?: Vector, y?: Vector) {
  if (!x || !y || x.space !== y.space || x.values.length !== y.values.length) return 0
  let dot = 0,
    a = 0,
    b = 0
  for (let i = 0; i < x.values.length; i++) {
    const p = x.values[i],
      q = y.values[i]
    dot += p * q
    a += p * p
    b += q * q
  }
  return Math.max(0, dot / Math.sqrt(a * b) || 0)
}
const scoped = (k: Kind) => ['fact', 'preference', 'relation'].includes(k)

/** Trusted callers supply evidence. Model-generated notes have a separate namespace and trust ceiling. */
export class Mind {
  db: Store
  who: Scope
  constructor(db: Store, who: Scope) {
    this.db = db
    this.who = { ...who }
    scopeKey(who)
  }
  all(at?: number): Memory[] {
    if (at === undefined) return this.db.list(this.who, 'memory')
    const map = new Map<string, Memory>()
    for (const e of this.db.entries(this.who))
      if (e.at <= at) for (const p of e.changes) if (p.table === 'memory') map.set(p.id, p.value as Memory)
    // Withdrawal is a present-day restriction, including on historical reads.
    return [...map.values()].filter(m => !blocked(this.db, this.who, 'memory', m.id))
  }
  private keyed(kind: Kind, key: string): Memory[] {
    return this.db
      .rows(
        "SELECT value FROM live_projection WHERE owner=? AND section='memory' AND json_extract(value,'$.kind')=? AND json_extract(value,'$.key')=? ORDER BY seq DESC",
        scopeKey(this.who),
        kind,
        key,
      )
      .map((r) => JSON.parse(r.value))
  }
  observe(o: Observation, correction = false) {
    return this.db.transaction(() => {
      str(o.key, 160)
      str(o.text, 8192)
      str(o.source, 300)
      ensure(
        ['fact', 'preference', 'failure', 'episode', 'procedure', 'relation', 'note'].includes(o.kind),
        'unknown kind',
      )
      ensure(!correction || scoped(o.kind), 'only scoped beliefs can be corrected')
      ensure((o.aliases || []).length <= 32 && (o.aliases || []).every((x) => str(x, 100)), 'bad aliases')
      checkGates(o.requiresAny ?? [])
      if (o.vector) checkVector(o.vector)
      if (o.claim !== undefined) {
        ensure(scoped(o.kind), 'claim metadata requires scoped belief')
        str(o.claim.subject, 120)
        str(o.claim.property, 120)
        if (o.claim.ref !== undefined) str(o.claim.ref, 120)
        if (o.claim.boundary !== undefined) str(o.claim.boundary, 120)
        if (o.claim.asOf !== undefined) str(o.claim.asOf, 64)
        if (o.claim.unit !== undefined) str(o.claim.unit, 64)
      }
      const now = this.db.clock()
      if (o.value !== undefined)
        ensure(scoped(o.kind) && size(canonical(o.value)) <= 8192, 'invalid structured evidence')
      if (o.expires !== undefined)
        ensure(Number.isSafeInteger(o.expires) && o.expires > now, 'invalid expiry')
      const conf = o.confidence ?? (o.kind === 'note' ? 0.25 : 0.9)
      ensure(conf > 0 && conf <= 1, 'confidence out of range')
      const priors = scoped(o.kind)
        ? this.keyed(o.kind, o.key).filter((m) => ['active', 'disputed'].includes(m.status))
        : []
      const matches = (m: Memory) =>
        o.value !== undefined && m.value !== undefined
          ? canonical(o.value) === canonical(m.value)
          : m.text === o.text && o.value === m.value
      const duplicate = priors.find(
        (m) => matches(m) && m.source === o.source && (m.expires ?? Infinity) > now,
      )
      if (duplicate && !correction) return duplicate
      const dispute = !correction && priors.some((m) => !matches(m) && (m.expires ?? Infinity) > now)
      const parents = o.depends || []
      ensure(
        parents.length <= 16 &&
          parents.every((id) => this.valid(id, now) && !priors.some((p) => p.id === id)),
        'unavailable or circular evidence',
      )
      const memory: Memory = {
        ...o,
        at: now,
        id: uid(),
        status: dispute ? 'disputed' : 'active',
        prior: priors.map((m) => m.id),
        confidence: o.kind === 'note' ? Math.min(conf, 0.35) : conf,
        useful: 0,
        unhelpful: 0,
      }
      const replaced = priors.map((m) => patch({ ...m, status: dispute ? 'disputed' : 'superseded' }))
      this.db.append(
        this.who,
        dispute ? 'conflict' : correction ? 'corrected' : 'observed',
        { id: memory.id },
        [...replaced, patch(memory)],
      )
      return memory
    })
  }
  /** Narrow automatic use after a relevance error. Preserve the original fact and its dependencies. */
  qualify(id: string, requiresAny: string[], source: string) {
    str(source, 200)
    checkGates(requiresAny)
    ensure(requiresAny.length > 0, 'choose a field or relation')
    this.db.transaction(() => {
      const current = this.db.get<Memory>(this.who, 'memory', id)
      ensure(current && current.status === 'active' && scoped(current.kind), 'no active belief')
      this.db.append(this.who, 'qualified', { id, source, requiresAny }, [patch({ ...current, requiresAny })])
    })
  }
  /** Exact typed reads never synthesize an answer when evidence is missing or disputed. */
  resolve(key: string, kind: 'fact' | 'preference' | 'relation' = 'fact', at?: number) {
    str(key, 160)
    ensure(scoped(kind), 'unsupported exact lookup')
    const time = at ?? this.db.clock(),
      all = at === undefined ? this.keyed(kind, key) : this.all(at),
      cache = new Map(all.map((m) => [m.id, m]))
    const matching = all.filter((m) => m.key === key && m.kind === kind && (m.expires ?? Infinity) > time)
    const conflicts = matching.filter((m) => m.status === 'disputed')
    if (conflicts.length) return { state: 'disputed' as const, evidence: conflicts.map((m) => m.id) }
    const m = matching.find((m) => this.valid(m.id, time, 0, at === undefined ? undefined : cache))
    if (!m) return { state: 'unknown' as const, evidence: [] }
    return {
      state: 'known' as const,
      value: m.value === undefined ? m.text : m.value,
      evidence: [m.id],
      at: m.at,
      source: m.source,
    }
  }
  /** Resolve a structured factual claim by subject, property and qualifiers, preserving ambiguity and gaps. */
  resolveClaim(query: ClaimQuery, at?: number): SlotResolution {
    str(query.subject, 120)
    str(query.property, 120)
    if (query.boundary !== undefined) str(query.boundary, 120)
    if (query.asOf !== undefined) str(query.asOf, 64)
    const time = at ?? this.db.clock()
    const raw: Memory[] = at === undefined
      ? this.db
          .rows(
            "SELECT value FROM live_projection WHERE owner=? AND section='memory' ORDER BY seq ASC, key",
            scopeKey(this.who),
          )
          .map((r) => JSON.parse(r.value))
      : this.all(at).reverse()
    const cache = at === undefined ? undefined : new Map(raw.map((m) => [m.id, m]))
    const subj = query.subject.trim().toLowerCase()
    const prop = query.property.trim().toLowerCase()
    const bnd = query.boundary?.trim().toLowerCase()
    const matching = raw.filter(
      (m) =>
        m.kind === 'fact' &&
        m.claim &&
        (m.expires ?? Infinity) > time &&
        m.claim.subject.trim().toLowerCase() === subj &&
        m.claim.property.trim().toLowerCase() === prop &&
        (bnd === undefined || m.claim.boundary?.trim().toLowerCase() === bnd) &&
        (query.asOf === undefined || m.claim.asOf === query.asOf),
    )
    const disputes = matching.filter((m) => m.status === 'disputed')
    if (disputes.length) {
      return {
        property: disputes[0].claim!.property,
        status: 'disputed',
        evidence: disputes.map((d) => d.claim?.ref ?? d.id),
        ...(query.boundary ? { boundary: query.boundary } : {}),
        ...(query.asOf ? { asOf: query.asOf } : {}),
      }
    }
    const valid = matching.filter((m) => this.valid(m.id, time, 0, cache))
    if (!valid.length) {
      return {
        property: query.property,
        status: 'unknown',
        ...(query.boundary ? { boundary: query.boundary } : {}),
        ...(query.asOf ? { asOf: query.asOf } : {}),
      }
    }
    const propName = valid[0].claim!.property
    if (query.boundary === undefined) {
      const boundaries = [...new Set(valid.map((m) => m.claim?.boundary).filter((x): x is string => !!x))]
      if (boundaries.length >= 2) {
        return { property: propName, status: 'clarify', askFor: 'boundary', alternatives: boundaries }
      }
    }
    if (query.asOf === undefined) {
      const asOfs = [...new Set(valid.map((m) => m.claim?.asOf).filter((x): x is string => !!x))]
      if (asOfs.length >= 2) {
        return {
          property: propName,
          status: 'clarify',
          askFor: 'asOf',
          alternatives: asOfs,
          ...(query.boundary ? { boundary: query.boundary } : {}),
        }
      }
    }
    const chosen = valid[valid.length - 1]
    // Re-pin the live version immediately before returning its value.
    if (at === undefined) ensure(this.valid(chosen.id, this.db.clock()), 'superseded or withdrawn claim')
    return {
      property: chosen.claim!.property,
      status: 'known',
      value: chosen.value === undefined ? chosen.text : chosen.value,
      evidence: [chosen.claim?.ref ?? chosen.id],
      memoryId: chosen.id,
      ...(chosen.claim?.boundary ? { boundary: chosen.claim.boundary } : {}),
      ...(chosen.claim?.asOf ? { asOf: chosen.claim.asOf } : {}),
      ...(chosen.claim?.unit ? { unit: chosen.claim.unit } : {}),
    }
  }
  /** Schema-only view of active claim subjects, properties and boundaries with zero answer values. */
  claimSchema() {
    const now = this.db.clock()
    const subjects = new Set<string>()
    const properties = new Set<string>()
    const boundaries = new Set<string>()
    for (const m of this.all()) {
      if (m.kind === 'fact' && m.claim && this.valid(m.id, now)) {
        subjects.add(m.claim.subject)
        properties.add(m.claim.property)
        if (m.claim.boundary) boundaries.add(m.claim.boundary)
      }
    }
    return { subjects: [...subjects], properties: [...properties], boundaries: [...boundaries] }
  }
  note(text: string, source: string, depends?: string[]) {
    return this.observe({
      key: 'hypothesis.' + sha(text).slice(0, 16),
      text,
      source,
      depends,
      kind: 'note',
      expires: this.db.clock() + 7 * 86400000,
    })
  }
  valid(id: string, at = this.db.clock(), depth = 0, cache?: Map<string, Memory>): boolean {
    const m = cache ? cache.get(id) : this.db.get<Memory>(this.who, 'memory', id)
    return (
      !!m &&
      depth < 32 &&
      m.status === 'active' &&
      (m.expires ?? Infinity) > at &&
      (m.depends || []).every((k) => this.valid(k, at, depth + 1, cache))
    )
  }
  rate(id: string, helpful: boolean) {
    this.db.transaction(() => {
      const m = this.db.get<Memory>(this.who, 'memory', id)
      ensure(m, 'memory missing')
      if (helpful) m.useful++
      else m.unhelpful++
      this.db.append(this.who, 'recallRated', { id, helpful }, [patch(m)])
    })
  }
  retire(id: string) {
    this.db.transaction(() => {
      const m = this.db.get<Memory>(this.who, 'memory', id)
      ensure(m, 'memory missing')
      this.db.append(this.who, 'retired', { id }, [patch({ ...m, status: 'retired' })])
    })
  }
  recall(
    query: string,
    opt: {
      maxBytes?: number
      limit?: number
      at?: number
      vector?: Vector
      notes?: boolean
      kinds?: Kind[]
      automatic?: boolean
    } = {},
  ): Recall {
    str(query, 16000)
    if (opt.vector) checkVector(opt.vector)
    const at = opt.at ?? this.db.clock(),
      max = opt.maxBytes ?? 4000
    ensure(max >= 32 && max <= 65536, 'invalid context budget')
    const q = terms(query).slice(0, 64)
    const stem = new Set<string>(),
      candidates: Memory[] = []
    if (opt.at === undefined && q.length) {
      const expr = q.map((t) => '"' + t + '"').join(' OR ')
      const sql =
        "SELECT p.key,p.value FROM recall JOIN live_projection p ON p.owner=recall.owner AND p.section='memory' AND p.key=recall.key WHERE recall.owner=? AND recall MATCH ?"
      for (const row of this.db.rows(sql, scopeKey(this.who), expr)) {
        stem.add(row.key)
        candidates.push(JSON.parse(row.value))
      }
    }
    const all = opt.vector || opt.at !== undefined ? this.all(opt.at) : candidates
    const cache = opt.at === undefined ? undefined : new Map(all.map((m) => [m.id, m]))
    const ranked: { m: Memory; score: number; words: Set<string> }[] = []
    const conflicts = new Set<string>()
    for (const m of all) {
      if ((m.kind === 'note' && !opt.notes) || (opt.kinds && !opt.kinds.includes(m.kind))) continue
      const words = new Set(terms(encode(m)))
      const exact = q.filter((t) => words.has(t)).length
      const sim = cosine(opt.vector, m.vector)
      if (!exact && !stem.has(m.id) && sim < 0.42) continue
      // Discovery and injection are distinct. Shared words like "station" cannot identify a station.
      if (opt.automatic && m.requiresAny?.length && !m.requiresAny.some((p) => covers(q, p))) continue
      if (opt.automatic && sim < 0.82 && ![m.key, ...(m.aliases || [])].some((label) => covers(q, label)))
        continue
      if (m.status === 'disputed' && (m.expires ?? Infinity) > at) conflicts.add(m.key)
      if (!this.valid(m.id, at, 0, cache)) continue
      const focus = terms(m.key + ' ' + (m.aliases || []).join(' ')).filter((t) => q.includes(t)).length
      const relevance = (exact + focus * 1.6) / Math.sqrt(Math.max(1, q.length) * Math.max(1, words.size))
      const usefulness = (2 + m.useful) / (3 + m.useful + m.unhelpful)
      const recency = 1 / (1 + Math.max(0, at - m.at) / (1000 * 86400 * 30))
      const score =
        (relevance + sim * 1.7 + (stem.has(m.id) ? 0.18 : 0)) *
        (m.confidence ?? 1) *
        (0.6 + usefulness * 0.4) *
        (scoped(m.kind) ? 1.25 : 0.65 + 0.35 * recency)
      ranked.push({ m, score, words })
    }
    ranked.sort((a, b) => b.score - a.score || b.m.at - a.m.at || a.m.id.localeCompare(b.m.id))
    const hits: Match[] = [],
      issues: string[] = [],
      selected: Set<string>[] = []
    const bytes = () => size(canonical({ hits, conflicts: issues }))
    for (const key of conflicts) {
      issues.push(key)
      if (bytes() > max) issues.pop()
    }
    for (const { m, score, words } of ranked) {
      if (hits.length >= Math.min(24, opt.limit ?? 8)) break
      if (
        selected.some((v) => [...words].filter((t) => v.has(t)).length / Math.max(words.size, v.size) > 0.89)
      )
        continue
      hits.push({
        id: m.id,
        key: m.key,
        text: m.text,
        kind: m.kind,
        source: m.source,
        at: m.at,
        provisional: m.kind === 'note',
        score: +score.toFixed(4),
      })
      if (bytes() > max) hits.pop()
      else selected.push(words)
    }
    return { hits, conflicts: issues, bytes: bytes() }
  }
  /** Retire stale material from active retrieval without rewriting the evidence log. */
  consolidate(retainEpisodes = 40) {
    ensure(Number.isInteger(retainEpisodes) && retainEpisodes >= 0, 'invalid retention')
    return this.db.transaction(() => {
      const all = this.all(),
        at = this.db.clock(),
        seen = new Set<string>(),
        changes: Patch[] = []
      const needed = new Set(all.filter((m) => m.status === 'active').flatMap((m) => m.depends || []))
      let episodic = 0
      for (const m of all) {
        if (m.status !== 'active' || needed.has(m.id)) continue
        const sig = canonical([m.kind, m.key, m.text])
        const redundant = ['episode', 'note', 'failure'].includes(m.kind) && seen.has(sig)
        if (
          (m.expires ?? Infinity) <= at ||
          redundant ||
          (m.kind === 'episode' && ++episodic > retainEpisodes)
        )
          changes.push(patch({ ...m, status: 'retired' }))
        seen.add(sig)
      }
      for (let i = 0; i < changes.length; i += 32)
        this.db.append(
          this.who,
          'consolidated',
          { count: changes.slice(i, i + 32).length },
          changes.slice(i, i + 32),
        )
      return {
        retired: changes.length,
        remaining: all.filter((m) => m.status === 'active').length - changes.length,
      }
    })
  }
}
