import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { indexRoots, initLineage, registerExport } from './lineage.ts'
import { initDirect } from './direct.ts'

export type Value = null | boolean | number | string | Value[] | { [key: string]: Value }
export type Scope = { world: string; agent: string }
export const uid = () => randomUUID() as string
export const size = (s: string) => Buffer.byteLength(s)
export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export function ensure(test: unknown, message: string): asserts test {
  if (!test) throw new Error(message)
}
export function ident(value: unknown): string {
  ensure(
    typeof value === 'string' &&
      /^[a-zA-Z][a-zA-Z0-9_.-]{0,95}$/.test(value) &&
      !['constructor', 'prototype'].includes(value),
    'invalid identifier',
  )
  return value
}
export function str(v: unknown, limit = 8000): string {
  ensure(typeof v === 'string' && v.trim() && size(v) <= limit, 'expected bounded nonempty text')
  return v
}
export function canonical(v: unknown, level = 0): string {
  ensure(level < 48, 'too deeply nested')
  if (Array.isArray(v)) return '[' + v.map((e) => canonical(e, level + 1)).join(',') + ']'
  if (v !== null && typeof v === 'object') {
    ensure(
      Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null,
      'plain JSON required',
    )
    return (
      '{' +
      Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, x]) => JSON.stringify(k) + ':' + canonical(x, level + 1))
        .join(',') +
      '}'
    )
  }
  ensure(
    v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v),
    'invalid JSON value',
  )
  return JSON.stringify(v)
}
export const equal = (a: unknown, b: unknown) => canonical(a) === canonical(b)
export const compact = (v: unknown, cap = 16384) => {
  const data = canonical(v)
  ensure(size(data) <= cap, 'value exceeds byte limit')
  return data
}
export const scopeKey = (s: Scope) => ident(s.world) + '/' + ident(s.agent)
export const terms = (s: string) => [
  ...new Set(
    s
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || [],
  ),
]
export type Table =
  | 'memory'
  | 'sample'
  | 'skill'
  | 'head'
  | 'proposal'
  | 'attempt'
  | 'issue'
  | 'grade'
  | 'index'
export type Patch = { table: Table; id: string; value: unknown; tokens?: string }
export type Entry = {
  seq: number
  at: number
  source: string
  kind: string
  data: unknown
  changes: Patch[]
  previous: string
  hash: string
}
export type Capsule = { format: 'continuum/1'; source: string; entries: Entry[]; digest: string }
const sections = ['memory', 'sample', 'skill', 'head', 'proposal', 'attempt', 'issue', 'grade', 'index']
const empty = '0'.repeat(64)
type Row = Record<string, any>

/** Hash-linked decisions with an atomic query projection. Mutable orchestration is never imported. */
export class Store {
  db: DatabaseSync
  clock: () => number
  constructor(filename = ':memory:', clock: () => number = Date.now) {
    this.clock = clock
    this.db = new DatabaseSync(filename)
    this.db.exec(`
      PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS history(
        owner TEXT NOT NULL, seq INTEGER NOT NULL, entry TEXT NOT NULL, hash TEXT NOT NULL,
        PRIMARY KEY(owner,seq));
      CREATE TABLE IF NOT EXISTS projection(
        owner TEXT NOT NULL, section TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, seq INTEGER NOT NULL,
        PRIMARY KEY(owner,section,key));
      CREATE INDEX IF NOT EXISTS entity_key ON projection(owner,section,json_extract(value,'$.kind'),json_extract(value,'$.key'));
      CREATE INDEX IF NOT EXISTS by_contract ON projection(owner,section,json_extract(value,'$.contract'));
      CREATE VIRTUAL TABLE IF NOT EXISTS recall USING fts5(owner UNINDEXED,key UNINDEXED,terms,tokenize='porter unicode61');
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,owner TEXT NOT NULL,rev INTEGER NOT NULL,state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS journal(run TEXT NOT NULL,seq INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(run,seq));
    `)
    // Local orchestration only. History, projection and continuum/1 are unchanged.
    this.transaction(() => {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS learning_schema(version INTEGER PRIMARY KEY);
        INSERT INTO learning_schema SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM learning_schema);
      `)
      const version = this.rows('SELECT version FROM learning_schema')[0].version
      ensure(version >= 1 && version <= 3, 'unsupported learning schema')
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS learning_run(
          world TEXT NOT NULL, run TEXT NOT NULL, firstRevision INTEGER NOT NULL,
          PRIMARY KEY(world,run));
        CREATE TABLE IF NOT EXISTS learning_event(
          world TEXT NOT NULL, agent TEXT NOT NULL, key TEXT NOT NULL, run TEXT NOT NULL,
          rev INTEGER NOT NULL, frame TEXT NOT NULL, phase TEXT NOT NULL, effect TEXT NOT NULL,
          outcome TEXT NOT NULL, disposition TEXT NOT NULL, reason TEXT NOT NULL, refs TEXT NOT NULL,
          policy TEXT NOT NULL, observedAt INTEGER NOT NULL, digest TEXT NOT NULL,
          PRIMARY KEY(world,agent,key));
        CREATE INDEX IF NOT EXISTS learning_by_run ON learning_event(world,run,rev);
        CREATE TABLE IF NOT EXISTS candidate(
          world TEXT NOT NULL, agent TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL,
          kind TEXT NOT NULL, origin TEXT NOT NULL, firstEvent TEXT NOT NULL, target TEXT NOT NULL,
          expires INTEGER NOT NULL, occurrences INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY(world,agent,id));
        CREATE INDEX IF NOT EXISTS novelty ON candidate(world,agent,fingerprint,expires);
        CREATE INDEX IF NOT EXISTS candidate_target ON candidate(world,agent,target,expires);
        CREATE TABLE IF NOT EXISTS review_job(
          world TEXT NOT NULL, agent TEXT NOT NULL, event TEXT NOT NULL, candidate TEXT NOT NULL,
          checker TEXT NOT NULL, target TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0, budget INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(world,agent,event,checker,target), UNIQUE(world,agent,candidate));
      `)
      if (version === 1) {
        this.db.exec(`
          ALTER TABLE review_job ADD COLUMN lease TEXT NOT NULL DEFAULT '';
          ALTER TABLE review_job ADD COLUMN leaseUntil INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE review_job ADD COLUMN nextDue INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE review_job ADD COLUMN lastFailure TEXT NOT NULL DEFAULT '';
          ALTER TABLE review_job ADD COLUMN fixtureSource TEXT NOT NULL DEFAULT '';
          ALTER TABLE review_job ADD COLUMN fixtureVersion TEXT NOT NULL DEFAULT '';
          UPDATE learning_schema SET version=2;
        `)
      }
      this.db.exec(`
        CREATE INDEX IF NOT EXISTS due_reviews ON review_job(world,agent,checker,state,nextDue);
        CREATE TABLE IF NOT EXISTS feedback_event(
          world TEXT NOT NULL, agent TEXT NOT NULL, key TEXT NOT NULL, source TEXT NOT NULL,
          externalId TEXT NOT NULL, digest TEXT NOT NULL, event TEXT NOT NULL,
          observedAt INTEGER NOT NULL, result TEXT NOT NULL,
          PRIMARY KEY(world,agent,source,externalId), UNIQUE(world,agent,key));
        CREATE INDEX IF NOT EXISTS feedback_by_event ON feedback_event(world,agent,event);
        CREATE TABLE IF NOT EXISTS review_result(
          world TEXT NOT NULL, agent TEXT NOT NULL, candidate TEXT NOT NULL,
          feedback TEXT NOT NULL, checker TEXT NOT NULL, target TEXT NOT NULL,
          PRIMARY KEY(world,agent,candidate));
        CREATE TABLE IF NOT EXISTS repair_queue(
          world TEXT NOT NULL, agent TEXT NOT NULL, contract TEXT NOT NULL,
          description TEXT NOT NULL, source TEXT NOT NULL, policy TEXT NOT NULL, triggerKey TEXT NOT NULL,
          PRIMARY KEY(world,agent,contract));
        CREATE TABLE IF NOT EXISTS use_decision(
          world TEXT NOT NULL, agent TEXT NOT NULL, event TEXT NOT NULL,
          run TEXT NOT NULL, rev INTEGER NOT NULL,
          channel TEXT NOT NULL, interpretation TEXT NOT NULL,
          offered TEXT NOT NULL, selected TEXT NOT NULL, pinned TEXT NOT NULL,
          outcome TEXT NOT NULL, verdict TEXT NOT NULL, observedAt INTEGER NOT NULL,
          PRIMARY KEY(world,agent,event));
        CREATE INDEX IF NOT EXISTS use_decision_by_run ON use_decision(world,run,rev);
        CREATE TABLE IF NOT EXISTS applicability_case(
          world TEXT NOT NULL, agent TEXT NOT NULL, id TEXT NOT NULL,
          contract TEXT NOT NULL, query TEXT NOT NULL, input TEXT NOT NULL,
          expect TEXT NOT NULL, askFor TEXT NOT NULL DEFAULT '',
          alternatives TEXT NOT NULL DEFAULT '[]', source TEXT NOT NULL,
          split TEXT NOT NULL DEFAULT 'train', used INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(world,agent,id));
        CREATE INDEX IF NOT EXISTS applicability_by_contract ON applicability_case(world,agent,contract);
        UPDATE learning_schema SET version=3;
      `)
      initDirect(this)
      initLineage(this)
    })
  }
  close() {
    this.db.close()
  }
  rows(sql: string, ...args: (string | number)[]): Row[] {
    return this.db.prepare(sql).all(...args)
  }
  run(sql: string, ...args: (string | number)[]) {
    return this.db.prepare(sql).run(...args)
  }
  transaction<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const out = fn()
      ensure(!(out instanceof Promise), 'no asynchronous transaction callbacks')
      this.db.exec('COMMIT')
      return out
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  get<T>(s: Scope, table: Table, key: string): T | undefined {
    const row = this.rows(
      'SELECT value FROM live_projection WHERE owner=? AND section=? AND key=?',
      scopeKey(s),
      table,
      key,
    )[0]
    return row ? JSON.parse(row.value) : undefined
  }
  list<T>(s: Scope, table: Table): T[] {
    return this.rows(
      'SELECT value FROM live_projection WHERE owner=? AND section=? ORDER BY seq DESC,key',
      scopeKey(s),
      table,
    ).map((r) => JSON.parse(r.value))
  }
  byContract<T>(s: Scope, table: Table, contract: string): T[] {
    return this.rows(
      "SELECT value FROM live_projection WHERE owner=? AND section=? AND json_extract(value,'$.contract')=? ORDER BY seq DESC",
      scopeKey(s),
      table,
      ident(contract),
    ).map((r) => JSON.parse(r.value))
  }
  private project(owner: string, e: Entry) {
    this.run('INSERT INTO history VALUES(?,?,?,?)', owner, e.seq, compact(e, 2_000_000), e.hash)
    for (const change of e.changes) {
      const { table, id, value, tokens } = change
      ensure(sections.includes(table) && str(id, 256), 'unknown section')
      this.run(
        'INSERT OR REPLACE INTO projection VALUES(?,?,?,?,?)',
        owner,
        table,
        id,
        compact(value, 262144),
        e.seq,
      )
      if (table === 'memory') {
        this.run('DELETE FROM recall WHERE owner=? AND key=?', owner, id)
        if (tokens)
          this.run('INSERT INTO recall(owner,key,terms) VALUES(?,?,?)', owner, id, str(tokens, 32768))
      }
    }
    indexRoots(this, owner, e)
  }
  append(s: Scope, kind: string, data: unknown, changes: Patch[] = []): Entry {
    return this.transaction(() => {
      const owner = scopeKey(s)
      const last = this.rows('SELECT seq,hash FROM history WHERE owner=? ORDER BY seq DESC LIMIT 1', owner)[0]
      const body = {
        seq: (last?.seq ?? 0) + 1,
        at: this.clock(),
        source: owner,
        kind: ident(kind),
        data,
        changes,
        previous: last?.hash ?? empty,
      }
      const entry = { ...body, hash: sha(canonical(body)) }
      this.project(owner, entry)
      return entry
    })
  }
  entries(s: Scope, after = 0): Entry[] {
    return this.rows(
      'SELECT entry FROM history WHERE owner=? AND seq>? ORDER BY seq',
      scopeKey(s),
      after,
    ).map((r) => JSON.parse(r.entry))
  }
  pack(s: Scope): Capsule {
    return this.transaction(() => {
      const entries = this.entries(s)
      const body = { format: 'continuum/1' as const, source: scopeKey(s), entries }
      const capsule = { ...body, digest: sha(canonical(body)) }
      verifyCapsule(capsule)
      registerExport(this, s, capsule.digest, entries.length)
      return capsule
    })
  }
  restore(s: Scope, capsule: Capsule, trustedDigest: string) {
    ensure(capsule.digest === trustedDigest, 'capsule digest is not the trusted digest')
    verifyCapsule(capsule)
    const owner = scopeKey(s)
    this.transaction(() => {
      ensure(
        !this.rows('SELECT 1 FROM history WHERE owner=? LIMIT 1', owner).length,
        'restore requires an empty destination',
      )
      for (const e of capsule.entries) this.project(owner, e)
      this.append(s, 'restored', { from: capsule.source, digest: trustedDigest })
    })
  }
}
export function verifyCapsule(c: Capsule) {
  const { digest, ...body } = c
  ensure(body.format === 'continuum/1' && sha(canonical(body)) === digest, 'invalid capsule hash')
  let previous = empty,
    next = 1
  for (const { hash, ...entry } of c.entries) {
    ensure(
      entry.seq === next++ && entry.previous === previous && sha(canonical(entry)) === hash,
      'broken history at ' + entry.seq,
    )
    previous = hash
  }
}
