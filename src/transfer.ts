import { canonical, ensure, str } from './store.ts'
import type { Value } from './store.ts'
import { shape } from './route.ts'

export type InterventionFamily = 'sets' | 'counts' | 'identity' | 'time'

export type InterventionSpec = {
  id: string
  family: InterventionFamily
  description: string
  roles: { item: string; scopeA: string; scopeB: string }
  expectedDelta: { scopeA: number; scopeB: number }
}

export type SyntheticCase<TState> = {
  base: TState
  intervened: TState
  evalScopeA: (state: TState) => number
  evalScopeB: (state: TState) => number
  witnessSummary: Record<string, Value>
}

export type InterventionWitness = {
  specId: string
  family: InterventionFamily
  beforeA: number
  beforeB: number
  afterA: number
  afterB: number
  deltaA: number
  deltaB: number
  passed: boolean
  reason: string
  syntheticState: Record<string, Value>
}

export type PublishedIntervention = {
  schema: 'intervention/1'
  spec: InterventionSpec
  originWitness: InterventionWitness
  originDomain: string
  keywords: string[]
  inputShape: string
}

export type TargetAnalogy<TState> = {
  targetDomain: string
  description: string
  keywords: string[]
  mapping: { item: string; scopeA: string; scopeB: string }
  constructWitness: () => SyntheticCase<TState>
}

export type AnalogyVerdict = {
  targetDomain: string
  adopted: boolean
  witness: InterventionWitness
  retrievalComparison: {
    byWords: boolean
    byShape: boolean
    byIntervention: boolean
  }
}

/** Verify an intervention relation on a synthetic state without private identifiers. */
export function evaluateIntervention<TState>(
  spec: InterventionSpec,
  synthetic: SyntheticCase<TState>,
): InterventionWitness {
  const beforeA = synthetic.evalScopeA(synthetic.base)
  const beforeB = synthetic.evalScopeB(synthetic.base)
  const afterA = synthetic.evalScopeA(synthetic.intervened)
  const afterB = synthetic.evalScopeB(synthetic.intervened)
  const deltaA = afterA - beforeA
  const deltaB = afterB - beforeB
  const passed = deltaA === spec.expectedDelta.scopeA && deltaB === spec.expectedDelta.scopeB
  return {
    specId: spec.id,
    family: spec.family,
    beforeA,
    beforeB,
    afterA,
    afterB,
    deltaA,
    deltaB,
    passed,
    reason: passed
      ? 'intervention_invariant_matched'
      : `expected delta (${spec.expectedDelta.scopeA}, ${spec.expectedDelta.scopeB}), got (${deltaA}, ${deltaB})`,
    syntheticState: JSON.parse(canonical(synthetic.witnessSummary)),
  }
}

/** Package an intervention relation alongside its verified synthetic witness for cross-domain transfer. */
export function publishIntervention<TState>(
  spec: InterventionSpec,
  originDomain: string,
  originCase: SyntheticCase<TState>,
  keywords: string[],
  sampleInput: Value,
): PublishedIntervention {
  str(spec.id, 120)
  str(originDomain, 120)
  const witness = evaluateIntervention(spec, originCase)
  ensure(witness.passed, 'origin intervention witness must pass before publication')
  return {
    schema: 'intervention/1',
    spec,
    originWitness: witness,
    originDomain,
    keywords: [...new Set(keywords.map((k) => k.toLowerCase()))],
    inputShape: shape(sampleInput),
  }
}

/** Test whether a published intervention transfers to a target domain by requiring a target-domain witness. */
export function testAnalogyTransfer<TState>(
  published: PublishedIntervention,
  target: TargetAnalogy<TState>,
  targetInputSample: Value,
): AnalogyVerdict {
  const targetCase = target.constructWitness()
  const witness = evaluateIntervention(published.spec, targetCase)
  const targetText = (target.description + ' ' + target.keywords.join(' ')).toLowerCase()
  const byWords = published.keywords.some((kw) => targetText.includes(kw))
  const byShape = published.inputShape === shape(targetInputSample)
  const byIntervention = witness.passed
  return {
    targetDomain: target.targetDomain,
    adopted: byIntervention,
    witness,
    retrievalComparison: {
      byWords,
      byShape,
      byIntervention,
    },
  }
}

/** Built-in synthetic witness constructor for geographical population boundaries (town vs station district). */
export function boundaryPopulationOrigin() {
  type PopWorld = { residents: { id: string; inTown: boolean; inDistrict: boolean }[] }
  const spec: InterventionSpec = {
    id: 'boundary-subset/1',
    family: 'counts',
    description: 'Adding one unit inside scopeA and outside scopeB increments scopeA by 1 and leaves scopeB unchanged',
    roles: { item: 'resident', scopeA: 'town', scopeB: 'station_district' },
    expectedDelta: { scopeA: 1, scopeB: 0 },
  }
  const base: PopWorld = { residents: [{ id: 'r1', inTown: true, inDistrict: true }] }
  const intervened: PopWorld = {
    residents: [
      { id: 'r1', inTown: true, inDistrict: true },
      { id: 'r2', inTown: true, inDistrict: false },
    ],
  }
  const originCase: SyntheticCase<PopWorld> = {
    base,
    intervened,
    evalScopeA: (w) => w.residents.filter((r) => r.inTown).length,
    evalScopeB: (w) => w.residents.filter((r) => r.inDistrict).length,
    witnessSummary: {
      baseCount: 1,
      addedUnit: { insideScopeA: true, insideScopeB: false },
    },
  }
  return publishIntervention(
    spec,
    'station-boundaries',
    originCase,
    ['count', 'boundary', 'members', 'residents', 'inside', 'branch'],
    { membersA: ['r1'], membersB: ['r1'], visits: [] },
  )
}
