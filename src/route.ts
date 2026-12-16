import { canonical, compact, ensure, ident, terms } from './store.ts'
import type { Value } from './store.ts'
import { execute } from './intent.ts'
import { School } from './learn.ts'

/** Value-free structural signatures. Arrays may vary in length and order. */
export function shape(v: Value): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return '[' + [...new Set(v.map(shape))].sort().join('|') + ']'
  if (typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => canonical(k) + ':' + shape(v[k]))
        .join(',') +
      '}'
    )
  return typeof v
}
export type Route = {
  state: 'unique' | 'ambiguous' | 'incompatible'
  candidates: { contract: string; version: string; relevance: number }[]
}
export function routes(school: School, input: Value, allowed: string[], query = ''): Route {
  compact(input)
  ensure(allowed.length <= 64, 'too many contracts')
  const signature = shape(input),
    keywords = new Set(terms(query))
  const candidates: Route['candidates'] = []
  for (const contract of new Set(allowed)) {
    const skill = school.current(ident(contract))
    if (!skill) continue
    const trained = school.cases(contract).some((c) => c.split === 'train' && shape(c.input) === signature)
    if (!trained) continue
    try {
      execute(skill.program, input)
    } catch {
      continue
    }
    const relevance = terms(contract + ' ' + skill.description).filter((w) => keywords.has(w)).length
    candidates.push({ contract, version: skill.id, relevance })
  }
  candidates.sort((a, b) => b.relevance - a.relevance || a.contract.localeCompare(b.contract))
  return {
    state: !candidates.length ? 'incompatible' : candidates.length === 1 ? 'unique' : 'ambiguous',
    candidates,
  }
}
/** Only for closed sets. The caller asserts that one of the allowed contracts applies. */
export function dispatch(school: School, input: Value, allowed: string[]) {
  const route = routes(school, input, allowed)
  if (route.state !== 'unique') return { route, receipt: null }
  const { contract, version } = route.candidates[0]
  return { route, receipt: school.apply(contract, input, version) }
}
