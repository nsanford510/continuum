import { canonical, ensure, ident, str } from './store.ts'
import type { Value } from './store.ts'
import { School } from './learn.ts'
import { casesApplicability, evaluateSkillExams } from './applicability.ts'
import type { Grade, Result, Proposal } from './learn.ts'

export type Exercise = { contract: string; description: string; source: string }
export type Outcome = {
  phase: 'collecting' | 'monitoring' | 'promoted' | 'abstained' | 'rejected'
  received: number
  active: string | null
  report?: Result
}

/**
 * Supervised lifelong learning. The host supplies verified outcomes one at a time.
 * Three distinct examples start induction. The next two stay private until scoring.
 * A failed skill is quarantined by School.grade before any more work is served.
 */
export class Practice {
  school: School
  constructor(school: School) {
    this.school = school
  }
  review(exercise: Exercise, input: Value, expected: Value, receipt?: string): Outcome {
    const { contract, description, source } = exercise
    ident(contract)
    str(description, 500)
    str(source, 200)
    const school = this.school
    if (receipt) {
      const r = school.db.get<{ contract: string; input: Value }>(school.who, 'attempt', receipt)
      ensure(
        r && r.contract === contract && canonical(r.input) === canonical(input),
        'wrong receipt for exercise',
      )
      if (school.db.get<Grade>(school.who, 'grade', receipt)) {
        const sample = school.cases(contract).find((c) => canonical(c.input) === canonical(input))
        ensure(
          sample && canonical(sample.expected) === canonical(expected),
          'contradictory oracle label, version the contract',
        )
      } else {
        school.grade(receipt, expected, source)
      }
    } else {
      const cases = school.cases(contract)
      const live = school.current(contract)
      if (live) {
        const result = school.apply(contract, input, live.id)
        school.grade(result.id, expected, source)
      } else {
        const split = cases.filter((c) => c.split === 'train').length < 3 ? 'train' : 'sealed'
        school.teach(contract, split, [{ input, expected }], source)
      }
    }
    return this.rehearse(exercise)
  }
  rehearse(exercise: Exercise, allowProposal = true): Outcome {
    const { contract, description } = exercise,
      school = this.school
    const cases = school.cases(contract),
      active = school.current(contract)?.id ?? null
    const pending = cases.filter((x) => x.split === 'sealed' && !x.used).length
    const base = { received: cases.length, active }
    if (active) return { ...base, phase: 'monitoring' }
    if (pending < 2) return { ...base, phase: 'collecting' }
    // One candidate per fresh challenge. No ranking on hidden labels.
    const reviewed = new Set(
      school.db
        .entries(school.who)
        .filter((e) => e.kind === 'practiced')
        .map((e) => (e.data as { proposal: string }).proposal),
    )
    const candidate = allowProposal
      ? school.db
          .list<Proposal>(school.who, 'proposal')
          .find((p) => p.contract === contract && !reviewed.has(p.id))
      : undefined
    const report = casesApplicability(school.db, school.who, contract).length
      ? evaluateSkillExams(school, contract, description, { proposalId: candidate?.id }).execution
      : school.evaluate(contract, description, candidate?.id)
    school.db.append(school.who, 'practiced', {
      contract,
      proposal: candidate?.id ?? null,
      result: report.status,
    })
    if (!candidate && report.status === 'abstained' && report.reason.startsWith('no bounded')) {
      // An unsolved task can accumulate training evidence. Never expose evaluated holdouts to a model.
      const next = cases.find((c) => c.split === 'sealed' && !c.used)
      if (next)
        school.db.append(school.who, 'moreTraining', { contract }, [
          { table: 'sample', id: next.id, value: { ...next, split: 'train' } },
        ])
    }
    return {
      phase: report.status,
      active: school.current(contract)?.id ?? null,
      received: cases.length,
      report,
    }
  }
}
