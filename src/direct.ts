import { fingerprint } from './intent.ts'
import { School } from './learn.ts'
import type { Receipt } from './learn.ts'
import { declined, recordDirect } from './learning.ts'
import type { FrameResult, LearningPolicy } from './learning.ts'
import { Mind } from './memory.ts'
import { shape } from './route.ts'
import { canonical, ensure, equal, ident, scopeKey, sha, size, str } from './store.ts'
import type { Scope, Store, Value } from './store.ts'

export type DirectRequest =
  | { op: 'resolve'; key: string }
  | { op: 'apply'; contract: string; input: Value; version: string }
export type DirectResponse = { key: string; result: ReturnType<Mind['resolve']> | Receipt }

export function initDirect(db: Store) {
  db.db.exec(`
    CREATE TABLE IF NOT EXISTS direct_operation(
      world TEXT NOT NULL, agent TEXT NOT NULL, operationId TEXT NOT NULL, requestHash TEXT NOT NULL,
      policy TEXT NOT NULL, event TEXT NOT NULL, receipt TEXT NOT NULL, resultHash TEXT NOT NULL,
      PRIMARY KEY(world,agent,operationId), UNIQUE(world,agent,event));
  `)
}

/** A trusted host supplies an exact request. The retry index contains no raw inputs or answers. */
export function direct(
  db: Store, scope: Scope, operationId: string, request: DirectRequest, policy?: LearningPolicy,
): DirectResponse {
  scopeKey(scope)
  const { world, agent } = scope
  str(operationId, 200)
  const body = canonical(request, 12)
  ensure(size(body) <= 16384, 'direct request exceeds byte limit')
  const r: DirectRequest = JSON.parse(body)
  ensure(r && (r.op === 'resolve' || r.op === 'apply'), 'invalid direct request')
  if (r.op === 'resolve') str(r.key, 160)
  else {
    ident(r.contract)
    str(r.version, 100)
    ensure(r.input !== undefined, 'missing direct input')
  }
  const version = policy ? str(policy.version, 96) : 'synthetic-local/1'
  if (policy) {
    let permitted = false
    try {
      permitted = policy.retain({
        world, agent, run: operationId, frame: operationId, phase: 'direct', goal: r.op,
        input: r.op === 'resolve' ? r.key : structuredClone(r.input), observation: JSON.parse(body),
      }) === true
    } catch {
      // A failing host filter denies retention before any receipt is created.
    }
    ensure(permitted, 'direct retention denied')
  }

  return db.transaction(() => {
    const requestHash = sha(body)
    const prior = db.rows(
      'SELECT * FROM direct_operation WHERE world=? AND agent=? AND operationId=?',
      world, agent, operationId,
    )[0]
    if (prior) {
      ensure(prior.requestHash === requestHash, 'direct operation ID conflict')
      ensure(prior.policy === version, 'direct policy changed')
    }

    let result: DirectResponse['result'], outcome: FrameResult
    if (r.op === 'resolve') {
      // Re-resolve dependencies, disputes, corrections and expiry on every retry.
      result = new Mind(db, scope).resolve(r.key)
      outcome = { kind: 'resolve', evidence: result.state === 'known' ? result.evidence : [] }
    } else {
      const school = new School(db, scope)
      const skill = school.current(r.contract)
      ensure(!declined(db, scope, version, 'apply', r, r.version, 'skill'), 'previously declined use')
      ensure(skill && skill.id === r.version && fingerprint(skill.program) === skill.hash,
        'unavailable direct skill version')
      const signature = shape(r.input)
      ensure(school.cases(r.contract).some(c => c.split === 'train' && shape(c.input) === signature),
        'invalid direct input shape')
      // Revalidate the live version and receipt without executing an already served request.
      const receipt = prior
        ? db.get<Receipt>(scope, 'attempt', prior.receipt)
        : school.apply(r.contract, r.input, r.version)
      ensure(receipt && receipt.contract === r.contract && receipt.skill === r.version && equal(receipt.input, r.input),
        'unavailable direct receipt')
      result = receipt
      outcome = { kind: 'apply', receipt: receipt.id, skill: receipt.skill, input: receipt.input }
    }

    const resultHash = sha(canonical(result))
    if (prior) {
      ensure(prior.resultHash === resultHash, 'stale direct response')
      return { key: prior.event, result }
    }
    const key = recordDirect(db, scope, operationId, r, outcome, version)
    const inserted = db.run(
      `INSERT INTO direct_operation(world,agent,operationId,requestHash,policy,event,receipt,resultHash)
       VALUES(?,?,?,?,?,?,?,?)`,
      world, agent, operationId, requestHash, version, key, 'id' in result ? result.id : '', resultHash,
    )
    ensure(inserted.changes === 1, 'direct operation write failed')
    return { key, result }
  })
}
