import { canonical, compact, equal, ensure, sha, str } from './store.ts'
import type { Value } from './store.ts'

/** Intent/1. Each instruction transforms a single JSON value. No file, network, clock or eval. */
export type Op =
  | [
      | 'trim'
      | 'upper'
      | 'lower'
      | 'words'
      | 'reverse'
      | 'sort'
      | 'unique'
      | 'count'
      | 'sum'
      | 'round'
      | 'number'
      | 'string'
      | 'abs',
    ]
  | ['split' | 'join' | 'get' | 'prefix' | 'suffix', string]
  | ['at' | 'take' | 'drop' | 'add' | 'multiply', number]
  | ['replace', string, string]
  | ['map', Program]
  | ['where', string, Value]
  | ['if', Value, Program, Program]
  | ['record', Record<string, Program>]
export type Program = Op[]
export type Pair = { input: Value; expected: Value }
export const opSet = {
  trim: 0,
  upper: 0,
  lower: 0,
  words: 0,
  reverse: 0,
  sort: 0,
  unique: 0,
  count: 0,
  sum: 0,
  round: 0,
  number: 0,
  string: 0,
  abs: 0,
  split: 1,
  join: 1,
  get: 1,
  prefix: 1,
  suffix: 1,
  at: 1,
  take: 1,
  drop: 1,
  add: 1,
  multiply: 1,
  replace: 2,
  map: 1,
  where: 2,
  if: 3,
  record: 1,
} as const
export function validate(program: unknown, depth = 0): asserts program is Program {
  if (!depth) compact(program, 8192)
  ensure(Array.isArray(program) && program.length <= 16 && depth <= 5, 'Intent depth or length exceeded')
  for (const op of program) {
    ensure(
      Array.isArray(op) &&
        typeof op[0] === 'string' &&
        Object.hasOwn(opSet, op[0]) &&
        op.length === opSet[op[0] as keyof typeof opSet] + 1,
      'invalid Intent instruction',
    )
    const [code, a, b, c] = op
    if (['split', 'join', 'get', 'prefix', 'suffix', 'replace', 'where'].includes(code))
      ensure(typeof a === 'string' && a.length <= 128, 'string operand required')
    if (['at', 'take', 'drop'].includes(code)) ensure(Number.isSafeInteger(a), 'integer operand required')
    if (['add', 'multiply'].includes(code)) ensure(Number.isFinite(a), 'numeric operand required')
    if (code === 'replace')
      ensure(a.length > 0 && typeof b === 'string' && b.length <= 128, 'invalid replacement')
    if (code === 'map') validate(a, depth + 1)
    if (code === 'if') {
      validate(b, depth + 1)
      validate(c, depth + 1)
    }
    if (code === 'record') {
      ensure(
        a && typeof a === 'object' && !Array.isArray(a) && Object.keys(a).length <= 16,
        'expected field map',
      )
      for (const [key, p] of Object.entries(a)) {
        str(key, 64)
        validate(p, depth + 1)
      }
    }
  }
}
function list(v: Value): Value[] {
  ensure(Array.isArray(v) && v.length <= 512, 'array required, maximum 512 items')
  return v
}
function string(v: Value) {
  ensure(typeof v === 'string', 'expected a string')
  return v
}
function number(v: Value) {
  ensure(typeof v === 'number' && Number.isFinite(v), 'expected a finite number')
  return v
}
function field(v: Value, k: string) {
  ensure(
    v !== null && typeof v === 'object' && !Array.isArray(v) && Object.hasOwn(v, k),
    'missing field ' + k,
  )
  return v[k]
}
function one(v: Value, op: Op, fuel: { left: number }): Value {
  ensure(--fuel.left >= 0, 'instruction budget exhausted')
  switch (op[0]) {
    case 'trim':
      return string(v).trim()
    case 'upper':
      return string(v).toUpperCase()
    case 'lower':
      return string(v).toLowerCase()
    case 'words':
      return string(v).trim().split(/\s+/u).filter(Boolean)
    case 'split':
      return list(string(v).split(op[1], 513))
    case 'join':
      return list(v).map(string).join(op[1])
    case 'prefix':
      return op[1] + string(v)
    case 'suffix':
      return string(v) + op[1]
    case 'replace':
      return string(v).replaceAll(op[1], op[2])
    case 'at': {
      const result = (typeof v === 'string' ? [...v] : list(v)).at(op[1])
      ensure(result !== undefined, 'index out of range')
      return result
    }
    case 'take':
    case 'drop': {
      const a = typeof v === 'string' ? [...v] : list(v)
      const r = op[0] === 'take' ? a.slice(0, op[1]) : a.slice(op[1])
      return typeof v === 'string' ? r.join('') : r
    }
    case 'get':
      return field(v, op[1])
    case 'add':
      return number(v) + op[1]
    case 'multiply':
      return number(v) * op[1]
    case 'round':
      return Math.round(number(v))
    case 'abs':
      return Math.abs(number(v))
    case 'number':
      ensure(string(v).trim(), 'empty number')
      return number(Number(v))
    case 'string':
      return typeof v === 'string' ? v : canonical(v)
    case 'reverse':
      return typeof v === 'string' ? [...v].reverse().join('') : list(v).toReversed()
    case 'count':
      return typeof v === 'string' ? [...v].length : list(v).length
    case 'sort': {
      const a = list(v)
      ensure(
        a.every((x) => typeof x === 'number') || a.every((x) => typeof x === 'string'),
        'homogeneous numbers or strings required',
      )
      return a.toSorted((l, r) => (l < r ? -1 : l > r ? 1 : 0))
    }
    case 'unique':
      return [...new Map(list(v).map((x) => [canonical(x), x])).values()]
    case 'sum':
      return list(v)
        .map(number)
        .reduce((a, b) => a + b, 0)
    case 'where':
      return list(v).filter((x) => equal(field(x, op[1]), op[2]))
    case 'map': {
      let bytes = 0
      return list(v).map((x) => {
        const out = interpret(op[1], x, fuel)
        bytes += compact(out).length
        ensure(bytes < 16384, 'map too large')
        return out
      })
    }
    case 'if':
      return interpret(equal(v, op[1]) ? op[2] : op[3], v, fuel)
    case 'record':
      return Object.fromEntries(Object.entries(op[1]).map(([k, p]) => [k, interpret(p, v, fuel)]))
  }
}
function interpret(p: Program, input: Value, fuel: { left: number }): Value {
  let v = input
  for (const op of p) {
    v = one(v, op, fuel)
    compact(v)
  }
  return v
}
export function execute(p: Program, input: Value, limit = 1024): Value {
  validate(p)
  compact(input)
  return interpret(p, input, { left: limit })
}
export const fingerprint = (program: Program) => sha(canonical({ language: 'intent/1', program }))
function neighborhood(v: Value): Program {
  if (typeof v === 'string') {
    const options: Program = [['trim'], ['upper'], ['lower'], ['words'], ['number'], ['reverse'], ['count']]
    for (const separator of [':', '/', '-', '|', ',', '_', ';', '.', ' '])
      if (v.includes(separator)) options.push(['split', separator])
    return options
  }
  if (typeof v === 'number')
    return [
      ['abs'],
      ['round'],
      ['string'],
      ...[-1, 2, 10, 100, 0.01, 0.5].map((n) => ['multiply', n] as Op),
      ...[-1, 1, 7, 10].map((n) => ['add', n] as Op),
    ]
  if (Array.isArray(v)) {
    const choices: Program = [
      ['count'],
      ['sum'],
      ['sort'],
      ['unique'],
      ['reverse'],
      ['at', 0],
      ['at', -1],
      ['at', 1],
      ['at', 2],
    ]
    if (typeof v[0] === 'string')
      choices.push(
        ['map', [['trim']]],
        ['map', [['lower']]],
        ['map', [['upper']]],
        ...['', '-', ',', ' ', '/', '_'].map((s) => ['join', s] as Op),
      )
    if (v[0] && typeof v[0] === 'object')
      for (const k of Object.keys(v[0]).slice(0, 8)) choices.push(['map', [['get', k]]])
    return choices
  }
  if (v && typeof v === 'object')
    return Object.keys(v)
      .slice(0, 16)
      .map((k) => ['get', k])
  return []
}

/** Breadth-first program synthesis. Only the public training partition enters this function. */
export function induce(
  examples: Pair[],
  options: { depth?: number; effort?: number } = {},
): { program: Program | null; tried: number } {
  ensure(examples.length >= 2 && examples.length <= 64, 'provide 2 to 64 training cases')
  const depth = Math.min(7, options.depth ?? 5),
    effort = Math.min(50000, options.effort ?? 8000)
  const seed = examples.map((e) => e.input),
    target = canonical(examples.map((e) => e.expected))
  compact(seed, 64000)
  let tried = 0,
    used = 0
  const queue: { vs: Value[]; p: Program }[] = [{ vs: seed, p: [] }]
  const seen = new Set([sha(canonical(seed))])
  for (let i = 0; i < queue.length; i++) {
    const { vs, p } = queue[i]
    if (p.length >= depth) continue
    for (const op of neighborhood(vs[0])) {
      if (++tried > effort) return { program: null, tried: tried - 1 }
      try {
        const out = vs.map((v) => execute([op], v, 192)),
          key = canonical(out)
        if (key === target) return { program: [...p, op], tried }
        const h = sha(key)
        if (seen.has(h) || key.length > 48000 || used > 16_000_000 || p.length + 1 === depth) continue
        seen.add(h)
        used += key.length
        queue.push({ vs: out, p: [...p, op] })
      } catch {
        /* A type error prunes this branch. */
      }
    }
  }
  return { program: null, tried }
}
