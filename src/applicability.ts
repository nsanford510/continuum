import { canonical, compact, ensure, equal, ident, scopeKey, sha, size, str, terms, uid } from './store.ts'
import type { Scope, Store, Value } from './store.ts'
import { execute, fingerprint } from './intent.ts'
import type { Program } from './intent.ts'
import { School } from './learn.ts'
import type { Receipt, Skill, SkillGuard } from './learn.ts'
import { Mind } from './memory.ts'
import type { ClaimQuery, SlotResolution } from './memory.ts'
import { declined, recordUseDecision } from './learning.ts'
import type { UseChannel, UseOutcome } from './learning.ts'
import { blocked, isWithdrawn } from './lineage.ts'
import { shape } from './route.ts'

export type ApplicabilityCaseInput = {
  id?: string
  query: string
  input: Value
  expect: 'apply' | 'decline' | 'clarify'
  askFor?: string
  alternatives?: string[]
  source: string
  split?: 'train' | 'sealed'
}
export type ApplicabilityCase = {
  id: string
  contract: string
  query: string
  input: Value
  expect: 'apply' | 'decline' | 'clarify'
  askFor?: string
  alternatives?: string[]
  source: string
  split: 'train' | 'sealed'
  used: boolean
}

const stopWords = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'does', 'each', 'for', 'from',
  'give', 'have', 'how', 'in', 'into', 'is', 'it', 'items', 'list', 'many', 'me', 'of',
  'on', 'only', 'or', 'output', 'please', 'read', 'return', 'show', 'tell', 'that', 'the',
  'these', 'this', 'those', 'to', 'use', 'using', 'value', 'values', 'what', 'which', 'with',
])

const informative = (text: string) => terms(text).filter((w) => w.length >= 2 && !stopWords.has(w))

/** Record positive, negative (near-miss) and ambiguous applicability cases for a skill contract. */
export function teachApplicability(
  db: Store,
  scope: Scope,
  contract: string,
  cases: ApplicabilityCaseInput[],
): ApplicabilityCase[] {
  ident(contract)
  ensure(Array.isArray(cases) && cases.length > 0 && cases.length <= 64, 'invalid applicability batch')
  return db.transaction(() => {
    const out: ApplicabilityCase[] = []
    for (const c of cases) {
      str(c.query, 500)
      compact(c.input, 8192)
      str(c.source, 200)
      ensure(!isWithdrawn(db, scope, c.source), 'withdrawn applicability source')
      ensure(['apply', 'decline', 'clarify'].includes(c.expect), 'invalid applicability expectation')
      const split = c.split ?? 'train'
      ensure(split === 'train' || split === 'sealed', 'invalid applicability split')
      const id = c.id ? str(c.id, 128) : sha(canonical([contract, c.query, c.input]))
      const alts = c.alternatives ? c.alternatives.map((a) => str(a, 120)) : []
      db.run(
        `INSERT OR REPLACE INTO applicability_case
         (world, agent, id, contract, query, input, expect, askFor, alternatives, source, split, used)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,0)`,
        scope.world, scope.agent, id, contract, c.query, canonical(c.input),
        c.expect, c.askFor ?? '', canonical(alts), c.source, split,
      )
      out.push({
        id,
        contract,
        query: c.query,
        input: JSON.parse(canonical(c.input)),
        expect: c.expect,
        ...(c.askFor ? { askFor: c.askFor } : {}),
        ...(alts.length ? { alternatives: alts } : {}),
        source: c.source,
        split,
        used: false,
      })
    }
    return out
  })
}

/** Read applicability cases whose sources have not been withdrawn. */
export function casesApplicability(db: Store, scope: Scope, contract: string): ApplicabilityCase[] {
  ident(contract)
  const rows = db.rows(
    `SELECT id, contract, query, input, expect, askFor, alternatives, source, split, used
     FROM applicability_case WHERE world=? AND agent=? AND contract=? ORDER BY rowid`,
    scope.world, scope.agent, contract,
  )
  return rows
    .filter((r) => !isWithdrawn(db, scope, r.source))
    .map((r) => ({
      id: r.id,
      contract: r.contract,
      query: r.query,
      input: JSON.parse(r.input),
      expect: r.expect,
      ...(r.askFor ? { askFor: r.askFor } : {}),
      ...(r.alternatives !== '[]' ? { alternatives: JSON.parse(r.alternatives) } : {}),
      source: r.source,
      split: r.split,
      used: !!r.used,
    }))
}

/** Derive an applicability guard from positive, near-miss and underspecified cases. */
export function learnGuard(cases: ApplicabilityCaseInput[], inputShape?: string): SkillGuard {
  const applyCases = cases.filter((c) => c.expect === 'apply')
  const declineCases = cases.filter((c) => c.expect === 'decline')
  const clarifyCases = cases.filter((c) => c.expect === 'clarify')
  const applySets = applyCases.map((c) => new Set(informative(c.query)))
  const declineWords = new Set(declineCases.flatMap((c) => informative(c.query)))
  const clarifyWords = new Set(clarifyCases.flatMap((c) => informative(c.query)))
  const applyWords = new Set(applyCases.flatMap((c) => informative(c.query)))

  const forbiddenAny = [...declineWords].filter((w) => !applyWords.has(w)).sort()
  const discriminative = [...applyWords].filter((w) => !declineWords.has(w) && !clarifyWords.has(w)).sort()
  const requireAny =
    applySets.length > 0 &&
    discriminative.length > 0 &&
    applySets.every((set) => discriminative.some((w) => set.has(w))) &&
    (clarifyCases.length > 0 || declineCases.some((c) => applyWords.size > 0 && informative(c.query).some((w) => applyWords.has(w))))
      ? discriminative
      : []

  const keywordsAny = (discriminative.length && !requireAny.length ? discriminative : [...applyWords]).sort()
  const derivedShape = inputShape ?? (applyCases[0] ? shape(applyCases[0].input) : undefined)
  return {
    ...(keywordsAny.length ? { keywordsAny } : {}),
    ...(requireAny.length ? { requireAny } : {}),
    ...(forbiddenAny.length ? { forbiddenAny } : {}),
    ...(derivedShape ? { shape: derivedShape } : {}),
  }
}

/** Evaluate whether a skill guard admits a query and input shape. */
export function guardApplies(
  guard: SkillGuard | undefined,
  contract: string,
  description: string,
  query: string,
  input: Value,
): { ok: boolean; matchedKeywords: boolean; reason: string } {
  const qWords = new Set(terms(query))
  const contractWords = terms(contract)
  const exactContract = contractWords.length > 0 && contractWords.every((w) => qWords.has(w))
  if (guard?.shape && guard.shape !== shape(input)) {
    return { ok: false, matchedKeywords: false, reason: 'shape_mismatch' }
  }
  if (guard?.forbiddenAny?.some((w) => qWords.has(w.toLowerCase()))) {
    return { ok: false, matchedKeywords: false, reason: 'forbidden_term' }
  }
  const kwPool = guard?.keywordsAny?.length
    ? guard.keywordsAny.map((w) => w.toLowerCase())
    : informative(description)
  const matchedKeywords = exactContract || kwPool.some((w) => qWords.has(w))
  if (!matchedKeywords) {
    return { ok: false, matchedKeywords: false, reason: 'missing_keyword' }
  }
  if (guard?.requireAny?.length && !exactContract) {
    const hasRequired = guard.requireAny.some((w) => qWords.has(w.toLowerCase()))
    if (!hasRequired) {
      return { ok: false, matchedKeywords: true, reason: 'missing_required_qualifier' }
    }
  }
  return { ok: true, matchedKeywords: true, reason: 'matched' }
}

export type SelectionOutcome =
  | {
      status: 'executed'
      contract: string
      version: string
      output: Value
      receipt: Receipt
      offered: { contract: string; version: string }[]
      eventKey: string
    }
  | {
      status: 'clarify'
      askFor: string
      question: string
      alternatives: { contract: string; version: string; output: Value }[]
      offered: { contract: string; version: string }[]
      eventKey: string
    }
  | {
      status: 'refuse'
      reason: 'missing_skill' | 'pin_failed' | 'execution_failed'
      offered: { contract: string; version: string }[]
      eventKey: string
    }

/** Select, re-pin immediately before use, execute or clarify/refuse, and log every decision stage. */
export function selectSkill(
  db: Store,
  scope: Scope,
  query: string,
  input: Value,
  options: {
    allowed?: string[]
    overrideGuard?: Record<string, SkillGuard>
    channel?: UseChannel
    operationId?: string
    executeEnabled?: boolean
  } = {},
): SelectionOutcome {
  str(query, 1000)
  compact(input, 16384)
  const school = new School(db, scope)
  const catalog = school.catalog()
  const activeSkills: Skill[] = []
  for (const item of catalog) {
    if (options.allowed && !options.allowed.includes(item.contract)) continue
    const skill = school.current(item.contract)
    if (skill && !blocked(db, scope, 'skill', skill.id) &&
      !declined(db, scope, 'synthetic-local/1', query, input, skill.id, 'skill')) activeSkills.push(skill)
  }
  const offered = activeSkills.map((s) => ({ contract: s.contract, version: s.id }))
  const channel: UseChannel = options.channel ?? 'language'
  const opId = options.operationId ?? uid()
  const eventKey = canonical([scope.world, scope.agent, 'select', opId])
  const log = (selected: string, pinned: string, outcome: UseOutcome, verdict: string) => {
    recordUseDecision(db, {
      world: scope.world,
      agent: scope.agent,
      event: eventKey,
      run: opId,
      rev: 1,
      channel,
      interpretation: { query, shape: shape(input) },
      offered,
      selected,
      pinned,
      outcome,
      verdict,
    })
  }

  const compatible: { skill: Skill; output: Value; check: ReturnType<typeof guardApplies> }[] = []
  for (const skill of activeSkills) {
    const trained = school.cases(skill.contract).some((c) => c.split === 'train' && shape(c.input) === shape(input))
    if (!trained) continue
    let output: Value
    try {
      output = execute(skill.program, input)
    } catch {
      continue
    }
    const guard = options.overrideGuard?.[skill.contract] ?? skill.guard
    const check = guardApplies(guard, skill.contract, skill.description, query, input)
    compatible.push({ skill, output, check })
  }

  const passing = compatible.filter((c) => c.check.ok)
  if (passing.length === 1) {
    const chosen = passing[0].skill
    if (options.executeEnabled === false) {
      log(chosen.id, chosen.id, 'executed', 'dry_run')
      return {
        status: 'executed',
        contract: chosen.contract,
        version: chosen.id,
        output: passing[0].output,
        receipt: { id: 'dry-run', contract: chosen.contract, skill: chosen.id, input, output: passing[0].output, at: db.clock() },
        offered,
        eventKey,
      }
    }
    // Re-pin the selected version against live state immediately before execution.
    const pinned = school.current(chosen.contract)
    if (
      !pinned ||
      pinned.id !== chosen.id ||
      fingerprint(pinned.program) !== pinned.hash ||
      blocked(db, scope, 'skill', pinned.id)
    ) {
      log(chosen.id, pinned?.id ?? 'none', 'pin_failed', 'conflict')
      return { status: 'refuse', reason: 'pin_failed', offered, eventKey }
    }
    try {
      const receipt = school.apply(pinned.contract, input, pinned.id)
      log(chosen.id, pinned.id, 'executed', 'pending')
      return {
        status: 'executed',
        contract: pinned.contract,
        version: pinned.id,
        output: receipt.output,
        receipt,
        offered,
        eventKey,
      }
    } catch {
      log(chosen.id, pinned.id, 'execution_failed', 'conflict')
      return { status: 'refuse', reason: 'execution_failed', offered, eventKey }
    }
  }

  if (passing.length > 1) {
    const distinctOutputs = new Set(passing.map((p) => canonical(p.output)))
    if (distinctOutputs.size === 1) {
      const chosen = passing[0].skill
      if (options.executeEnabled === false) {
        log(chosen.id, chosen.id, 'executed', 'dry_run')
        return {
          status: 'executed',
          contract: chosen.contract,
          version: chosen.id,
          output: passing[0].output,
          receipt: { id: 'dry-run', contract: chosen.contract, skill: chosen.id, input, output: passing[0].output, at: db.clock() },
          offered,
          eventKey,
        }
      }
      const pinned = school.current(chosen.contract)
      if (!pinned || pinned.id !== chosen.id || blocked(db, scope, 'skill', pinned.id)) {
        log(chosen.id, pinned?.id ?? 'none', 'pin_failed', 'conflict')
        return { status: 'refuse', reason: 'pin_failed', offered, eventKey }
      }
      const receipt = school.apply(pinned.contract, input, pinned.id)
      log(chosen.id, pinned.id, 'executed', 'pending')
      return {
        status: 'executed',
        contract: pinned.contract,
        version: pinned.id,
        output: receipt.output,
        receipt,
        offered,
        eventKey,
      }
    }
    const alternatives = passing.map((p) => ({
      contract: p.skill.contract,
      version: p.skill.id,
      output: p.output,
    }))
    log('clarify', 'none', 'clarified', 'pending')
    return {
      status: 'clarify',
      askFor: 'interpretation',
      question:
        'Ambiguous request: competing skills disagree (' +
        alternatives.map((a) => `${a.contract} => ${canonical(a.output)}`).join(' vs ') +
        ').',
      alternatives,
      offered,
      eventKey,
    }
  }

  // Zero strict passes: check if multiple compatible skills matched keywords yet missed a disambiguating qualifier.
  const keywordRivals = compatible.filter((c) => c.check.matchedKeywords && c.check.reason === 'missing_required_qualifier')
  if (keywordRivals.length > 1) {
    const distinctOutputs = new Set(keywordRivals.map((p) => canonical(p.output)))
    if (distinctOutputs.size === 1) {
      const chosen = keywordRivals[0].skill
      if (options.executeEnabled === false) {
        log(chosen.id, chosen.id, 'executed', 'dry_run')
        return {
          status: 'executed',
          contract: chosen.contract,
          version: chosen.id,
          output: keywordRivals[0].output,
          receipt: { id: 'dry-run', contract: chosen.contract, skill: chosen.id, input, output: keywordRivals[0].output, at: db.clock() },
          offered,
          eventKey,
        }
      }
      const pinned = school.current(chosen.contract)
      if (!pinned || pinned.id !== chosen.id || blocked(db, scope, 'skill', pinned.id)) {
        log(chosen.id, pinned?.id ?? 'none', 'pin_failed', 'conflict')
        return { status: 'refuse', reason: 'pin_failed', offered, eventKey }
      }
      const receipt = school.apply(pinned.contract, input, pinned.id)
      log(chosen.id, pinned.id, 'executed', 'pending')
      return {
        status: 'executed',
        contract: pinned.contract,
        version: pinned.id,
        output: receipt.output,
        receipt,
        offered,
        eventKey,
      }
    }
    const alternatives = keywordRivals.map((p) => ({
      contract: p.skill.contract,
      version: p.skill.id,
      output: p.output,
    }))
    log('clarify', 'none', 'clarified', 'pending')
    return {
      status: 'clarify',
      askFor: 'interpretation',
      question:
        'Underspecified request: competing skills disagree (' +
        alternatives.map((a) => `${a.contract} => ${canonical(a.output)}`).join(' vs ') +
        ').',
      alternatives,
      offered,
      eventKey,
    }
  }

  log('refuse', 'none', 'refused', 'none')
  return { status: 'refuse', reason: 'missing_skill', offered, eventKey }
}

export type ApplicabilityReport = {
  status: 'passed' | 'failed'
  passed: number
  total: number
  failures: { id: string; expect: string; actual: string; query: string }[]
}

/** Run the second (applicability / selection) exam independently of the execution exam. */
export function evaluateApplicability(
  db: Store,
  scope: Scope,
  contract: string,
  guard: SkillGuard,
  options: { split?: 'train' | 'sealed'; allowed?: string[]; overrideGuard?: Record<string, SkillGuard> } = {},
): ApplicabilityReport {
  ident(contract)
  const allCases = casesApplicability(db, scope, contract).filter(
    (c) => !options.split || c.split === options.split,
  )
  ensure(allCases.length > 0, 'no applicability cases')
  const failures: ApplicabilityReport['failures'] = []
  let passed = 0
  for (const c of allCases) {
    const out = selectSkill(db, scope, c.query, c.input, {
      allowed: options.allowed,
      overrideGuard: { ...options.overrideGuard, [contract]: guard },
      channel: 'selector',
      executeEnabled: false,
      operationId: 'exam-' + c.id,
    })
    const actual =
      out.status === 'executed' && out.contract === contract
        ? 'apply'
        : out.status === 'clarify'
          ? 'clarify'
          : 'decline'
    if (actual === c.expect) passed++
    else failures.push({ id: c.id, expect: c.expect, actual, query: c.query })
  }
  return { status: failures.length === 0 ? 'passed' : 'failed', passed, total: allCases.length, failures }
}

/** Run both execution and applicability exams independently for a contract and return combined diagnostics. */
export function evaluateSkillExams(
  school: School,
  contract: string,
  description: string,
  options: {
    proposalId?: string
    guard?: SkillGuard
    allowed?: string[]
    overrideGuard?: Record<string, SkillGuard>
  } = {},
) {
  const { db, who } = school
  return db.transaction(() => {
    const cases = casesApplicability(db, who, contract)
    const training = cases.filter(c => c.split === 'train')
    const guard = options.guard ?? (training.length ? learnGuard(training) : { keywordsAny: informative(description) })
    // A method awaiting its second exam must never be visible to other readers.
    const fresh = school.cases(contract).filter(c => c.split === 'sealed' && !c.used)
    db.db.exec('SAVEPOINT skill_exams')
    try {
      const execution = school.evaluate(contract, description, options.proposalId)
      const selection = cases.length
        ? evaluateApplicability(db, who, contract, guard, {
            allowed: options.allowed, overrideGuard: options.overrideGuard,
          })
        : { status: 'passed' as const, passed: 0, total: 0, failures: [] }
      const promoted = execution.status === 'promoted'
      const incumbentOnly = !options.proposalId && execution.status === 'abstained' && !!school.current(contract)
      const passed = (promoted || incumbentOnly) && selection.status === 'passed'
      if (promoted && !passed) {
        // Discard the tentative head, preserve the old head and consume the examined cases.
        db.db.exec('ROLLBACK TO skill_exams')
        db.append(who, 'evaluationRejected', { contract, reason: 'failed applicability exam',
          failedCases: selection.failures.map(f => f.id) }, fresh.map(c => ({
          table: 'sample', id: c.id, value: { ...c, used: true },
        })))
        execution.status = 'rejected'
        execution.reason = 'failed applicability exam'
        delete execution.skill
      } else if (passed && execution.skill) {
        const updated: Skill = { ...execution.skill, guard }
        db.append(who, 'qualified', { contract, id: updated.id, guard }, [
          { table: 'skill', id: updated.id, value: updated },
        ])
        execution.skill = updated
      }
      db.db.exec('RELEASE skill_exams')
      return { execution, selection, guard, overall: passed ? ('passed' as const) : ('failed' as const) }
    } catch (error) {
      db.db.exec('ROLLBACK TO skill_exams; RELEASE skill_exams')
      throw error
    }
  })
}

export type Disagreement = {
  input: Value
  outputA: Value
  outputB: Value
  transformation: string
}

function tryEval(program: Program, input: Value): { ok: true; value: Value } | { ok: false } {
  try {
    return { ok: true, value: execute(program, input, 256) }
  } catch {
    return { ok: false }
  }
}

export function disagreesOn(programA: Program, programB: Program, input: Value) {
  const a = tryEval(programA, input)
  const b = tryEval(programB, input)
  if (!a.ok || !b.ok) return { disagrees: false }
  return { disagrees: !equal(a.value, b.value), outputA: a.value, outputB: b.value }
}

function shiftIsoDate(s: string, days: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * 86400000
  return new Date(t).toISOString().slice(0, 10)
}

function transforms(v: Value): { label: string; value: Value }[] {
  const out: { label: string; value: Value }[] = []
  if (typeof v === 'string') {
    out.push(
      { label: 'append_space', value: v + ' ' },
      { label: 'prepend_space', value: ' ' + v },
      { label: 'wrap_spaces', value: ' ' + v + ' ' },
      { label: 'trim', value: v.trim() },
      { label: 'lowercase', value: v.toLowerCase() },
      { label: 'uppercase', value: v.toUpperCase() },
      { label: 'reverse', value: [...v].reverse().join('') },
    )
    for (const d of ['|', ',', '/', ';', ' ']) {
      if (v.includes(d)) {
        const parts = v.split(d)
        out.push({ label: 'duplicate_segment', value: v + d + parts[parts.length - 1] })
        if (parts.length >= 2) out.push({ label: 'reverse_segments', value: [...parts].reverse().join(d) })
        for (const alt of ['|', ',', '/', ';', ' ']) {
          if (alt !== d) out.push({ label: 'swap_delimiter', value: v.replaceAll(d, alt) })
        }
      }
    }
    const shifted = shiftIsoDate(v, 1)
    if (shifted) out.push({ label: 'shift_date', value: shifted })
  } else if (Array.isArray(v)) {
    if (v.length > 0) {
      out.push({ label: 'duplicate_first', value: [v[0], ...v] })
      out.push({ label: 'duplicate_last', value: [...v, v[v.length - 1]] })
      out.push({ label: 'reverse', value: [...v].reverse() })
      if (v.length >= 2) {
        out.push({ label: 'swap_first_two', value: [v[1], v[0], ...v.slice(2)] })
      }
    }
    if (v.every((x) => typeof x === 'number')) {
      out.push({ label: 'append_zero', value: [...v, 0] })
    }
    if (v.every((x) => typeof x === 'string')) {
      out.push({ label: 'pad_first', value: [' ' + String(v[0]) + ' ', ...v.slice(1)] })
    }
  } else if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      for (const child of transforms(val).slice(0, 6)) {
        out.push({ label: `field_${k}_${child.label}`, value: { ...v, [k]: child.value } })
      }
    }
  }
  return out
}

function shrinkWitness(programA: Program, programB: Program, start: Value): Value {
  let current = start
  for (let pass = 0; pass < 32; pass++) {
    let improved = false
    const candidates: Value[] = []
    if (typeof current === 'string') {
      const chars = [...current]
      for (let i = 0; i < chars.length; i++) {
        candidates.push([...chars.slice(0, i), ...chars.slice(i + 1)].join(''))
      }
    } else if (Array.isArray(current) && current.length > 1) {
      for (let i = 0; i < current.length; i++) {
        candidates.push([...current.slice(0, i), ...current.slice(i + 1)])
      }
    } else if (current && typeof current === 'object') {
      const rec = current as Record<string, Value>
      const entries = Object.entries(rec)
      for (const [k] of entries) {
        if (entries.length > 1) {
          const rest = Object.fromEntries(entries.filter(([x]) => x !== k))
          candidates.push(rest)
        }
        const shrunkField = shrinkWitness(programA, programB, rec[k])
        if (!equal(shrunkField, rec[k])) candidates.push({ ...rec, [k]: shrunkField })
      }
    }
    let bestSize = size(canonical(current))
    for (const cand of candidates) {
      const candSize = size(canonical(cand))
      if (candSize >= bestSize) continue
      if (disagreesOn(programA, programB, cand).disagrees) {
        current = cand
        bestSize = candSize
        improved = true
      }
    }
    if (!improved) break
  }
  return current
}

/** Search for the smallest valid input on which two rival programs disagree. */
export function findDisagreement(
  programA: Program,
  programB: Program,
  seeds: Value[],
  options: { maxCandidates?: number } = {},
): Disagreement | null {
  const maxCandidates = options.maxCandidates ?? 256
  const seen = new Set<string>()
  let checked = 0
  const inspect = (cand: Value, transformation: string): Disagreement | null => {
    const key = canonical(cand)
    if (seen.has(key)) return null
    seen.add(key)
    if (++checked > maxCandidates) return null
    const d = disagreesOn(programA, programB, cand)
    if (!d.disagrees) return null
    const smallest = shrinkWitness(programA, programB, cand)
    const final = disagreesOn(programA, programB, smallest)
    return final.disagrees
      ? { input: smallest, outputA: final.outputA!, outputB: final.outputB!, transformation }
      : { input: cand, outputA: d.outputA!, outputB: d.outputB!, transformation }
  }

  for (const seed of seeds) {
    const direct = inspect(seed, 'seed')
    if (direct) return direct
  }
  for (const seed of seeds) {
    for (const tr of transforms(seed)) {
      const found = inspect(tr.value, tr.label)
      if (found) return found
      if (checked >= maxCandidates) return null
    }
  }
  return null
}

export type ClaimVocabulary = {
  subjects?: string[]
  properties?: { name: string; aliases?: string[] }[]
  boundaries?: { name: string; aliases?: string[] }[]
}

const months: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
}

const defaultProperties: { name: string; aliases: string[] }[] = [
  { name: 'marker', aliases: ['registry marker', 'station register', 'marker', 'register'] },
  { name: 'population', aliases: ['population', 'people', 'residents', 'inhabitants', 'census', 'headcount'] },
  { name: 'elevation', aliases: ['elevation', 'altitude', 'height'] },
]

function parseDate(text: string): string | undefined {
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text)
  if (iso) return iso[1]
  const dmy = /\b(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})\b/i.exec(text)
  if (dmy) return `${dmy[3]}-${months[dmy[2].toLowerCase()]}-${dmy[1].padStart(2, '0')}`
  const mdy = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(text)
  if (mdy) return `${mdy[3]}-${months[mdy[1].toLowerCase()]}-${mdy[2].padStart(2, '0')}`
  return undefined
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function matchPhrase(text: string, phrase: string): { matched: string; index: number } | undefined {
  const m = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'i').exec(text)
  return m ? { matched: m[0], index: m.index } : undefined
}

function extractSubject(text: string, vocabulary?: ClaimVocabulary): string | undefined {
  for (const s of [...(vocabulary?.subjects ?? [])].sort((a, b) => b.length - a.length)) {
    if (matchPhrase(text, s)) return s
  }
  const ignore = new Set([
    'What', 'How', 'Give', 'Read', 'Show', 'Tell', 'Find', 'List', 'Check', 'Which', 'When',
    'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
  ])
  const ofEntity = /\bof\s+([A-Z][a-zA-Z0-9_-]{1,})\b/.exec(text)
  if (ofEntity && !ignore.has(ofEntity[1])) return ofEntity[1]
  const forEntity = /\bfor\s+([A-Z][a-zA-Z0-9_-]{1,})\b/.exec(text)
  if (forEntity && !ignore.has(forEntity[1])) return forEntity[1]
  const caps = text.match(/\b[A-Z][a-zA-Z0-9_-]{1,}\b/g) ?? []
  return caps.find((w) => !ignore.has(w))
}

function extractProperty(
  text: string,
  subject: string | undefined,
  vocabulary?: ClaimVocabulary,
): { property?: string; matchedPhrase?: string } {
  const tryMatch = (props: { name: string; aliases?: string[] }[]) => {
    const pairs: { name: string; alias: string }[] = []
    for (const p of props) {
      for (const alias of new Set([p.name, ...(p.aliases ?? [])])) pairs.push({ name: p.name, alias })
    }
    pairs.sort((a, b) => b.alias.length - a.alias.length)
    for (const { name, alias } of pairs) {
      const hit = matchPhrase(text, alias)
      if (hit) return { property: name, matchedPhrase: hit.matched }
    }
    return undefined
  }
  if (vocabulary?.properties?.length) {
    const vocabHit = tryMatch(vocabulary.properties)
    if (vocabHit) return vocabHit
  }
  const defaultHit = tryMatch(defaultProperties)
  if (defaultHit) return defaultHit
  const head = /\b(?:what|which)\s+(?:is|was|are|were)\s+(?:the\s+)?([a-z][a-z0-9_-]{2,})\b/i.exec(text)
  if (head && !stopWords.has(head[1].toLowerCase())) {
    return { property: head[1].toLowerCase(), matchedPhrase: head[1] }
  }
  const poss = /(?:'s|’s)\s+([a-z][a-z0-9_-]{2,})\b/i.exec(text)
  if (poss && !stopWords.has(poss[1].toLowerCase())) {
    return { property: poss[1].toLowerCase(), matchedPhrase: poss[1] }
  }
  if (subject) {
    const afterSubj = new RegExp(`\\b${escapeRegExp(subject)}\\s+([a-z][a-z0-9_-]{2,})\\b`, 'i').exec(text)
    if (afterSubj && !stopWords.has(afterSubj[1].toLowerCase())) {
      return { property: afterSubj[1].toLowerCase(), matchedPhrase: afterSubj[1] }
    }
  }
  const generic = /\b(?:the\s+)?([a-z][a-z0-9_-]{2,})\s+(?:of|for)\s+[A-Z]/i.exec(text)
  if (generic && !stopWords.has(generic[1].toLowerCase())) {
    return { property: generic[1].toLowerCase(), matchedPhrase: generic[1] }
  }
  return {}
}

function extractBoundary(
  text: string,
  subject: string | undefined,
  matchedProperty: string | undefined,
  vocabulary?: ClaimVocabulary,
): string | undefined {
  for (const b of [...(vocabulary?.boundaries ?? [])].sort((a, b) => b.name.length - a.name.length)) {
    for (const alias of [b.name, ...(b.aliases ?? [])]) {
      if (matchPhrase(text, alias)) return b.name
    }
  }
  // Syntactic boundary fallback: "the <boundary>'s <property>", "in the <boundary> of <Subject>", or "in the <Subject> <boundary> on".
  const isKnownPropertyPhrase = (phrase: string) => {
    const allProps = [...defaultProperties, ...(vocabulary?.properties ?? [])]
    return allProps.some((p) =>
      [p.name, ...(p.aliases ?? [])].some((a) => a.toLowerCase() === phrase.toLowerCase()),
    )
  }
  const possessive = /\bthe\s+([a-z][a-z\s-]{1,40}?)(?:'s|’s)\s+[a-z]/i.exec(text)
  if (possessive) {
    const candidate = possessive[1].trim().toLowerCase()
    if (!isKnownPropertyPhrase(candidate)) return candidate
  }
  const inOf = /\bin\s+the\s+([a-z][a-z\s-]{1,40}?)\s+of\s+[A-Z]/i.exec(text)
  if (inOf) {
    const candidate = inOf[1].trim().toLowerCase()
    if (!isKnownPropertyPhrase(candidate)) return candidate
  }
  if (subject) {
    const subjPhrase = new RegExp(`\\bin\\s+the\\s+${escapeRegExp(subject)}\\s+([a-z][a-z\\s-]{1,40}?)(?:\\s+(?:on|as\\s+of|in)\\b|[?.!,]|$)`, 'i').exec(text)
    if (subjPhrase) {
      const candidate = subjPhrase[1].trim().toLowerCase()
      if ((!matchedProperty || candidate !== matchedProperty.toLowerCase()) && !isKnownPropertyPhrase(candidate)) {
        return candidate
      }
    }
  }
  return undefined
}

/** Interpret a natural-language claim query into typed slot requests without inspecting answer values. */
export function interpretClaimQuery(query: string, vocabulary?: ClaimVocabulary): ClaimQuery[] {
  str(query, 2000)
  const globalSubject = extractSubject(query, vocabulary)
  const globalAsOf = parseDate(query)
  const rawClauses = query.split(/\s+(?:and|&)\s+/i).map((c) => c.trim()).filter(Boolean)
  const clauses = rawClauses.length > 1 && rawClauses.every((c) => !!extractProperty(c, extractSubject(c, vocabulary) ?? globalSubject, vocabulary).property)
    ? rawClauses
    : [query]

  const slots: ClaimQuery[] = []
  for (const clause of clauses) {
    const subject = extractSubject(clause, vocabulary) ?? globalSubject
    const { property, matchedPhrase } = extractProperty(clause, subject, vocabulary)
    if (!subject || !property) continue
    const boundary = extractBoundary(clause, subject, matchedPhrase, vocabulary)
    const asOf = parseDate(clause) ?? (clauses.length === 1 ? globalAsOf : undefined)
    slots.push({
      subject,
      property,
      ...(boundary ? { boundary } : {}),
      ...(asOf ? { asOf } : {}),
    })
  }
  return slots
}

// A reviewed counterexample can transfer to a paraphrase only when both questions
// resolve to one identical slot in a known vocabulary. Never infer a positive fact.
export function declinedParaphrase(db: Store, scope: Scope, policy: string, version: string,
  subject: string, goal: string) {
  const prior = db.rows(`SELECT json_extract(d.interpretation,'$.goal') AS goal FROM candidate c
    JOIN review_result r ON r.world=c.world AND r.agent=c.agent AND r.candidate=c.id
    JOIN feedback_event f ON f.world=r.world AND f.agent=r.agent AND f.key=r.feedback
    JOIN use_decision d ON d.world=f.world AND d.agent=f.agent AND d.event=f.event
    JOIN learning_event e ON e.world=d.world AND e.agent=d.agent AND e.key=d.event
    WHERE c.world=? AND c.agent=? AND c.expires>? AND c.target=r.target AND r.target=? AND r.checker='check-selection/1'
      AND e.policy=? AND e.outcome='cite' AND json_extract(f.result,'$.verdict')='conflict'
      AND NOT EXISTS (SELECT 1 FROM source_withdrawal WHERE owner=? AND source=f.source)`,
    scope.world, scope.agent, db.clock(), version, policy, scopeKey(scope))
  if (!prior.length) return false
  const slot = (text: string) => {
    if (!text || size(text) > 2000 || !matchPhrase(text, subject)) return
    const slots = interpretClaimQuery(text, { subjects: [subject] })
    if (slots.length === 1 && defaultProperties.some(p => p.name === slots[0].property)) return canonical(slots[0])
  }
  const requested = slot(goal)
  return !!requested && prior.some(row => slot(row.goal) === requested &&
    declined(db, scope, policy, row.goal, null, version, 'fact'))
}

/** Resolve explicit host-supplied typed claim slots with immediate re-pinning and decision logging. */
export function resolveClaimsTyped(
  db: Store,
  scope: Scope,
  requests: ClaimQuery[],
  options: { operationId?: string } = {},
): { slots: SlotResolution[]; eventKey: string } {
  const mind = new Mind(db, scope)
  const opId = options.operationId ?? uid()
  const eventKey = canonical([scope.world, scope.agent, 'typed-claim', opId])
  const slots = requests.map((req) => mind.resolveClaim(req))
  const offered = mind.all().filter((m) => m.kind === 'fact' && m.claim).map((m) => ({
    id: m.claim?.ref ?? m.id,
    subject: m.claim!.subject,
    property: m.claim!.property,
  }))
  const selected = slots.map((s) => (s.status === 'known' ? s.evidence[0] : s.status)).join(',')
  const pinned = slots.map((s) => (s.status === 'known' ? s.memoryId : 'none')).join(',')
  const outcome: UseOutcome = slots.some((s) => s.status === 'known')
    ? 'cited'
    : slots.some((s) => s.status === 'clarify')
      ? 'clarified'
      : 'abstained'
  recordUseDecision(db, {
    world: scope.world,
    agent: scope.agent,
    event: eventKey,
    run: opId,
    rev: 1,
    channel: 'typed',
    interpretation: requests,
    offered,
    selected,
    pinned,
    outcome,
    verdict: 'pending',
  })
  return { slots, eventKey }
}

/** Interpret a natural-language query without inspecting answers, then resolve and pin each slot. */
export function resolveClaimsQuery(
  db: Store,
  scope: Scope,
  query: string,
  vocabulary?: ClaimVocabulary,
  options: { operationId?: string } = {},
): { queries: ClaimQuery[]; slots: SlotResolution[]; eventKey: string } {
  const mind = new Mind(db, scope)
  const opId = options.operationId ?? uid()
  const eventKey = canonical([scope.world, scope.agent, 'language-claim', opId])
  const schema = mind.claimSchema()
  const combined: ClaimVocabulary = {
    subjects: [...new Set([...(vocabulary?.subjects ?? []), ...schema.subjects])],
    properties: [
      ...(vocabulary?.properties ?? []),
      ...schema.properties.map((name) => ({ name })),
    ],
    boundaries: [
      ...(vocabulary?.boundaries ?? []),
      ...schema.boundaries.map((name) => ({ name })),
    ],
  }
  const queries = interpretClaimQuery(query, combined)
  const slots = queries.map((q) => mind.resolveClaim(q))
  const offered = mind.all().filter((m) => m.kind === 'fact' && m.claim).map((m) => ({
    id: m.claim?.ref ?? m.id,
    subject: m.claim!.subject,
    property: m.claim!.property,
  }))
  const selected = slots.length ? slots.map((s) => (s.status === 'known' ? s.evidence[0] : s.status)).join(',') : 'abstain'
  const pinned = slots.length ? slots.map((s) => (s.status === 'known' ? s.memoryId : 'none')).join(',') : 'none'
  const outcome: UseOutcome = slots.some((s) => s.status === 'known')
    ? 'cited'
    : slots.some((s) => s.status === 'clarify')
      ? 'clarified'
      : 'abstained'
  recordUseDecision(db, {
    world: scope.world,
    agent: scope.agent,
    event: eventKey,
    run: opId,
    rev: 1,
    channel: 'language',
    interpretation: { query, queries },
    offered,
    selected,
    pinned,
    outcome,
    verdict: 'pending',
  })
  return { queries, slots, eventKey }
}
