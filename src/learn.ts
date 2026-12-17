import { canonical, compact, ensure, equal, ident, scopeKey, sha, str, uid, Store } from './store.ts'
import type { Scope, Value, Patch } from './store.ts'
import { execute, fingerprint, induce, validate } from './intent.ts'
import type { Program, Pair } from './intent.ts'
import { Mind } from './memory.ts'

export type Case = Pair & {
  id: string
  contract: string
  split: 'train' | 'sealed' | 'regression'
  source: string
  used: boolean
  depends?: string[]
}
export type SkillGuard = {
  keywordsAny?: string[]
  requireAny?: string[]
  forbiddenAny?: string[]
  shape?: string
}
export type Skill = {
  id: string
  contract: string
  program: Program
  hash: string
  parent: string | null
  source: string
  at: number
  proof: { train: number; sealed: number; regression: number; digest: string }
  description: string
  proposal?: string
  guard?: SkillGuard
}
export type Proposal = {
  id: string
  contract: string
  program: Program
  source: string
  depends?: string[]
  guard?: SkillGuard
}
export type Result = {
  status: 'promoted' | 'rejected' | 'abstained'
  reason: string
  passed: number
  total: number
  skill?: Skill
}
type Head = { id: string | null; blocked: string[] }
export type Receipt = { id: string; contract: string; skill: string; input: Value; output: Value; at: number }
export type Grade = { id: string; correct: boolean; settled: string | null; stale: boolean }
const test = (p: Program, e: Pair) => {
  try {
    return equal(execute(p, e.input), e.expected)
  } catch {
    return false
  }
}
const caseKey = (contract: string, input: Value) => sha(canonical([contract, input]))
const cost = (p: Program) => canonical(p).length
const change = (table: Patch['table'], id: string, value: unknown): Patch => ({ table, id, value })

/** Training labels and evaluation labels enter through the host. A model cannot grade its own answer. */
export class School {
  db: Store
  who: Scope
  constructor(db: Store, who: Scope) {
    this.db = db
    this.who = { ...who }
  }
  cases(contract: string) {
    ident(contract)
    return this.db.byContract<Case>(this.who, 'sample', contract).sort((a, b) => a.id.localeCompare(b.id))
  }
  teach(contract: string, split: 'train' | 'sealed', examples: Pair[], source: string, depends?: string[]) {
    ident(contract)
    str(source, 200)
    ensure(
      ['train', 'sealed'].includes(split) && examples.length > 0 && examples.length <= 32,
      'invalid batch',
    )
    if (depends !== undefined) ensure(Array.isArray(depends) && depends.length <= 16, 'invalid dependencies')
    this.db.transaction(() => {
      const mind = new Mind(this.db, this.who)
      if (depends?.length) ensure(depends.every((dep) => mind.valid(dep)), 'unavailable evidence dependency')
      const batch = new Set<string>(),
        patches: Patch[] = []
      for (const { input, expected } of examples) {
        compact(input, 8192)
        compact(expected, 8192)
        const id = caseKey(contract, input)
        ensure(
          !this.db.get(this.who, 'sample', id) && !batch.has(id),
          'each input belongs to exactly one case',
        )
        ensure(
          split !== 'sealed' ||
            !this.db.byContract<Receipt>(this.who, 'attempt', contract).some((a) => equal(a.input, input)),
          'previously served input is not sealed',
        )
        batch.add(id)
        patches.push(
          change('sample', id, {
            id,
            contract,
            split,
            input,
            expected,
            source,
            used: false,
            ...(depends?.length ? { depends: [...depends] } : {}),
          }),
        )
      }
      this.db.append(this.who, 'labelled', { contract, source, split, count: examples.length }, patches)
    })
  }
  propose(contract: string, program: Program, source: string, depends?: string[], guard?: SkillGuard) {
    validate(program)
    ident(contract)
    str(source, 200)
    if (depends !== undefined) ensure(Array.isArray(depends) && depends.length <= 16, 'invalid dependencies')
    return this.db.transaction(() => {
      const mind = new Mind(this.db, this.who)
      if (depends?.length) ensure(depends.every((dep) => mind.valid(dep)), 'unavailable evidence dependency')
      const p: Proposal = {
        id: uid(),
        program,
        source,
        contract,
        ...(depends?.length ? { depends: [...depends] } : {}),
        ...(guard ? { guard: JSON.parse(canonical(guard)) } : {}),
      }
      this.db.append(this.who, 'candidate', { contract, id: p.id }, [change('proposal', p.id, p)])
      return p
    })
  }
  private head(contract: string): Head {
    return this.db.get<Head>(this.who, 'head', ident(contract)) ?? { id: null, blocked: [] }
  }
  current(contract: string) {
    const h = this.head(contract)
    return h.id ? this.db.get<Skill>(this.who, 'skill', h.id) : undefined
  }
  catalog() {
    return this.db
      .list<Skill>(this.who, 'skill')
      .filter((x) => this.head(x.contract).id === x.id)
      .map(({ contract, description, id, hash, proof }) => ({ contract, description, id, hash, proof }))
  }
  /** A failed challenge consumes the sealed cases too. No tuning against an exposed test set. */
  evaluate(contract: string, description: string, proposalId?: string): Result {
    ident(contract)
    str(description, 500)
    const available = this.cases(contract)
    const train = available.filter((x) => x.split === 'train'),
      sealed = available.filter((x) => x.split === 'sealed' && !x.used)
    const abstain = (reason: string): Result => ({ status: 'abstained', reason, passed: 0, total: 0 })
    if (train.length < 3) return abstain('need three training inputs')
    if (sealed.length < 2) return abstain('need two fresh sealed inputs')
    const proposal = proposalId ? this.db.get<Proposal>(this.who, 'proposal', proposalId) : undefined
    ensure(!proposalId || proposal?.contract === contract, 'unknown candidate')
    const search = proposal
      ? null
      : induce([...train, ...available.filter((c) => c.split === 'regression' || c.used)].slice(-64))
    const program = proposal?.program ?? search?.program
    if (!program) return abstain('no bounded program fit the training examples')
    const hash = fingerprint(program),
      previous = this.head(contract),
      incumbent = this.current(contract)
    if (previous.blocked.includes(hash)) return abstain('previously quarantined program')
    if (incumbent?.hash === hash) return abstain('already active')
    const source = proposal?.source ?? 'induction'
    const passTrain = train.filter((x) => test(program, x)).length
    if (passTrain !== train.length) {
      this.db.append(this.who, 'trainingRejected', { contract, hash, source, passTrain, total: train.length })
      return { status: 'rejected', reason: 'failed training', passed: passTrain, total: train.length }
    }
    const pass = available.filter((x) => test(program, x)).length,
      total = available.length
    const baseline = incumbent ? available.filter((x) => test(incumbent.program, x)).length : 0
    const proof = {
      train: train.length,
      sealed: sealed.length,
      regression: total - train.length - sealed.length,
      digest: sha(canonical(available.map(({ input, expected }) => [input, expected]))),
    }
    return this.db.transaction(() => {
      ensure(
        equal(available, this.cases(contract)) && equal(previous, this.head(contract)),
        'concurrent update, resubmit',
      )
      const patches: Patch[] = sealed.map((c) => change('sample', c.id, { ...c, used: true }))
      const report = { contract, hash, source, pass, total, baseline, proof, tried: search?.tried ?? 1 }
      const reject =
        pass !== total
          ? 'failed sealed or regression cases'
          : incumbent && baseline === total && cost(program) >= cost(incumbent.program)
            ? 'no measured improvement'
            : null
      if (reject) {
        this.db.append(this.who, 'evaluationRejected', { ...report, reason: reject }, patches)
        return { status: 'rejected', reason: reject, passed: pass, total }
      }
      const skill: Skill = {
        id: uid(),
        contract,
        hash,
        program,
        source,
        at: this.db.clock(),
        parent: incumbent?.id ?? null,
        proof,
        description,
        ...(proposal ? { proposal: proposal.id } : {}),
        ...(proposal?.guard ? { guard: proposal.guard } : {}),
      }
      patches.push(change('skill', skill.id, skill), change('head', contract, { ...previous, id: skill.id }))
      this.db.append(this.who, 'promoted', { ...report, id: skill.id }, patches)
      return {
        status: 'promoted',
        reason: incumbent ? 'better verified candidate' : 'first verified candidate',
        passed: pass,
        total,
        skill,
      }
    })
  }
  apply(contract: string, input: Value, expectedId?: string): Receipt {
    return this.db.transaction(() => {
      const skill = this.current(contract)
      ensure(skill && (!expectedId || skill.id === expectedId), 'verified skill missing or version changed')
      ensure(fingerprint(skill.program) === skill.hash, 'program changed')
      const output = execute(skill.program, input)
      const r: Receipt = { id: uid(), contract, skill: skill.id, at: this.db.clock(), input, output }
      this.db.append(this.who, 'applied', { receipt: r.id, contract, skill: r.skill }, [
        change('attempt', r.id, r),
      ])
      return r
    })
  }
  /** Only the host can call this with an independently verified outcome. */
  grade(receiptId: string, expected: Value, source: string): Grade {
    compact(expected, 8192)
    str(source, 200)
    return this.db.transaction(() => {
      const r = this.db.get<Receipt>(this.who, 'attempt', receiptId)
      ensure(r && !this.db.get(this.who, 'grade', receiptId), 'invalid or already graded receipt')
      const { contract, input } = r
      const id = caseKey(contract, input)
      const existing = this.db.get<Case>(this.who, 'sample', id)
      ensure(
        !existing || equal(existing.expected, expected),
        'contradictory oracle label, version the contract',
      )
      const next: Case = { contract, input, expected, id, source, split: 'regression', used: true }
      const changes: Patch[] = []
      if (!existing || (existing.split === 'sealed' && !existing.used))
        changes.push(change('sample', id, next))
      const h = this.head(contract),
        stale = h.id !== r.skill,
        correct = equal(expected, r.output)
      const live = this.current(contract)
      let restored = h.id
      if (live && !test(live.program, next)) {
        const blocked = new Set(h.blocked)
        blocked.add(live.hash)
        const all = [...this.cases(contract), next]
        restored = null
        let parent = live.parent
        while (parent) {
          const prev: Skill | undefined = this.db.get<Skill>(this.who, 'skill', parent)
          if (!prev) {
            const raw = this.db.rows(
              "SELECT value FROM projection WHERE owner=? AND section='skill' AND key=?",
              scopeKey(this.who),
              parent,
            )[0]
            ensure(raw, 'missing ancestor')
            parent = (JSON.parse(raw.value) as Skill).parent
            continue
          }
          if (!blocked.has(prev.hash) && all.every((c) => test(prev.program, c))) {
            restored = prev.id
            break
          }
          parent = prev.parent
        }
        changes.push(change('head', contract, { id: restored, blocked: [...blocked] }))
        new Mind(this.db, this.who).observe({
          kind: 'failure',
          key: contract,
          source,
          text:
            'A verified counterexample invalidated ' +
            contract +
            ' version ' +
            live.id +
            '. ' +
            (restored ? 'Restored a tested ancestor.' : 'No ancestor passed. Abstain or re-plan.'),
        })
      }
      const grade: Grade = { id: r.id, correct, settled: restored, stale }
      changes.push(change('grade', r.id, grade))
      this.db.append(
        this.who,
        h.id === restored ? 'graded' : restored ? 'rolledBack' : 'quarantined',
        { ...grade, source, contract },
        changes,
      )
      return grade
    })
  }
}
