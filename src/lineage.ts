import { ensure, scopeKey, str } from './store.ts'
import type { Entry, Scope, Store, Table } from './store.ts'

// Each projection version carries the transitive set of source roots that justified it.
// Including seq allows a formerly withdrawn input to be taught again independently
// without re-enabling any older method or receipt derived from the first witness.
export function initLineage(db: Store) {
  if (db.rows("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lineage'").length) return
  db.db.exec(`
    CREATE TABLE source_withdrawal(
      owner TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(owner,source));
    CREATE TABLE lineage(
      owner TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL,
      origin TEXT NOT NULL, source TEXT NOT NULL, contract TEXT NOT NULL,
      PRIMARY KEY(owner,kind,id,seq,origin,source));
    CREATE INDEX root_dependents ON lineage(source,origin,owner);
    CREATE INDEX contract_support ON lineage(owner,kind,contract);
    CREATE INDEX version_roots ON lineage(owner,seq);
    CREATE TABLE capsule_export(
      owner TEXT NOT NULL, digest TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(owner,digest));
    CREATE VIEW withdrawn_version AS
      SELECT l.owner,l.kind,l.id,l.seq FROM lineage l JOIN source_withdrawal w
      ON w.source=l.source AND w.owner IN (l.owner,l.origin);
    CREATE VIEW live_projection AS SELECT p.* FROM projection p WHERE NOT EXISTS (
      SELECT 1 FROM withdrawn_version b
      WHERE b.owner=p.owner AND b.kind=p.section AND b.id=p.key AND b.seq=p.seq);
  `)
  // Only index the history that actually exists, in dependency order. Never
  // backfill review verdicts or assume earlier exports were observed.
  for (const row of db.rows('SELECT owner,entry FROM history ORDER BY owner,seq'))
    indexRoots(db, row.owner, JSON.parse(row.entry))
}

type Derived = {
  source?: string
  depends?: string[]
  contract?: string
  skill?: string
  proposal?: string
}

export function indexRoots(db: Store, owner: string, entry: Entry) {
  const metadata = entry.data as { source?: string }
  for (const { table, id, value } of entry.changes) {
    const item = value as Derived
    const contract = item.contract ?? ''
    const add = (origin: string, source: string) => {
      db.run(
        'INSERT INTO lineage VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',
        owner, table, id, entry.seq, origin, str(source, 300), contract,
      )
    }
    // Memory IDs, skill versions, proposals, and receipts have immutable identities.
    const inherit = (kind: Table, parent: string) => {
      const roots = db.rows(
        'SELECT DISTINCT origin,source FROM lineage WHERE owner=? AND kind=? AND id=?',
        owner, kind, parent,
      )
      ensure(roots.length, 'missing source lineage')
      for (const root of roots) add(root.origin, root.source)
    }
    if (table === 'memory' || table === 'proposal' || table === 'sample' || table === 'skill')
      add(entry.source, item.source!)
    if (table === 'memory') {
      // Qualification and rating update a version without changing its ID.
      for (const row of db.rows("SELECT DISTINCT origin,source FROM lineage WHERE owner=? AND kind='memory' AND id=?", owner, id))
        add(row.origin, row.source)
      if (entry.kind === 'qualified' && metadata.source) add(entry.source, metadata.source)
    }
    for (const parent of item.depends ?? []) inherit('memory', parent)
    if (table === 'skill') {
      if (item.proposal) inherit('proposal', item.proposal)
      // Include training, sealed and regression sources available at promotion.
      // A later label must not retroactively become evidence for an older skill.
      const roots = db.rows(
        `SELECT DISTINCT origin,source FROM lineage l WHERE owner=? AND kind='sample' AND contract=?
         AND NOT EXISTS (SELECT 1 FROM withdrawn_version b
           WHERE b.owner=l.owner AND b.kind=l.kind AND b.id=l.id AND b.seq=l.seq)`,
        owner, contract,
      )
      ensure(roots.length, 'missing skill evidence')
      for (const root of roots) add(root.origin, root.source)
    }
    if (table === 'attempt') inherit('skill', item.skill!)
    if (table === 'grade') {
      inherit('attempt', id)
      if (metadata.source) add(entry.source, metadata.source)
    }
  }
  ensure(!db.rows('SELECT 1 FROM withdrawn_version WHERE owner=? AND seq=? LIMIT 1', owner, entry.seq).length,
    'withdrawn source')
}

export function isWithdrawn(db: Store, scope: Scope, source: string) {
  return !!db.rows('SELECT 1 FROM source_withdrawal WHERE owner=? AND source=?',
    scopeKey(scope), str(source, 300)).length
}

export function blocked(db: Store, scope: Scope, kind: Table, id: string) {
  return !!db.rows(
    `SELECT 1 FROM withdrawn_version b JOIN projection p
     ON b.owner=p.owner AND b.kind=p.section AND b.id=p.key AND b.seq=p.seq
     WHERE b.owner=? AND b.kind=? AND b.id=? LIMIT 1`,
    scopeKey(scope), kind, id,
  ).length
}

export function registerExport(db: Store, scope: Scope, digest: string, seq: number) {
  const owner = scopeKey(scope)
  // continuum/1 includes immutable *history*. Silently filtering it breaks its digest.
  ensure(!db.rows('SELECT 1 FROM withdrawn_version WHERE owner=? LIMIT 1', owner).length,
    'full history contains withdrawn material')
  db.run('INSERT INTO capsule_export VALUES(?,?,?) ON CONFLICT DO NOTHING', owner, digest, seq)
}

export function withdraw(db: Store, scope: Scope, source: string) {
  const owner = scopeKey(scope)
  str(source, 300)
  return db.transaction(() => {
    const result = db.run('INSERT INTO source_withdrawal VALUES(?,?,?) ON CONFLICT DO NOTHING',
      owner, source, db.clock())
    // The tombstone gates reads immediately, including another actor's imported
    // descendants in this store. Remove searchable terms in the same transaction.
    db.run(`DELETE FROM recall WHERE EXISTS (
      SELECT 1 FROM withdrawn_version b WHERE b.owner=recall.owner AND b.kind='memory' AND b.id=recall.key
    )`)
    const blockedIds = new Map<string, Set<string>>()
    for (const row of db.rows(
      `SELECT DISTINCT b.owner, b.id FROM withdrawn_version b JOIN projection p
       ON b.owner=p.owner AND b.kind=p.section AND b.id=p.key AND b.seq=p.seq`,
    )) {
      let set = blockedIds.get(row.owner)
      if (!set) {
        set = new Set<string>()
        blockedIds.set(row.owner, set)
      }
      set.add(row.id)
    }
    const jobs = db.rows(
      `SELECT j.world, j.agent, j.candidate, j.checker, j.target, j.fixtureSource, e.run, e.refs
       FROM review_job j
       JOIN learning_event e ON e.world=j.world AND e.agent=j.agent AND e.key=j.event
       WHERE j.state IN ('pending', 'leased', 'unresolved')`,
    )
    for (const job of jobs) {
      const jobOwner = job.world + '/' + job.agent
      const hidden = blockedIds.get(jobOwner)
      const refs = JSON.parse(job.refs) as string[]
      let dependent =
        (jobOwner === owner && job.fixtureSource === source) ||
        !!hidden?.has(job.target) ||
        refs.some((r) => !!hidden?.has(r))
      if (!dependent && job.checker === 'verify-input/1' && jobOwner === owner) {
        const started = db.rows('SELECT body FROM journal WHERE run=? AND seq=1', job.run)[0]
        if (started) {
          const detail = JSON.parse(started.body)?.detail as { submission?: { source?: string } } | undefined
          if (detail?.submission?.source === source) dependent = true
        }
      }
      if (dependent) {
        db.run(
          `UPDATE review_job SET state='cancelled', lease='', leaseUntil=0, nextDue=0, lastFailure='withdrawn_source'
           WHERE world=? AND agent=? AND candidate=?`,
          job.world, job.agent, job.candidate,
        )
      }
    }
    db.run('DELETE FROM repair_queue WHERE world=? AND agent=? AND source=?', scope.world, scope.agent, source)
    const affected = db.rows(
      'SELECT DISTINCT kind,id FROM lineage WHERE owner=? AND source=? ORDER BY kind,id', owner, source,
    ).map(row => ({ kind: row.kind as Table, id: row.id as string }))
    const exports = db.rows(
      `SELECT digest FROM capsule_export e WHERE owner=? AND EXISTS
       (SELECT 1 FROM lineage l WHERE l.owner=e.owner AND l.seq<=e.seq AND l.source=?) ORDER BY digest`,
      owner, source,
    ).map(row => row.digest as string)
    return {
      source, withdrawn: result.changes === 1, affected, exports,
      retained: ['history', 'projection', 'runs', 'journal', 'external capsules and backups'],
    }
  })
}
