import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Store, School, Practice, dispatch, execute, induce, validate } from '../src/index.ts'
import type { Program } from '../src/index.ts'
const who = { world: 'lab', agent: 'keeper' }
const exercise = { contract: 'tag', description: 'Last field uppercase', source: 'lab' }
const sample = (input: string) => ({ input, expected: input.split('|').at(-1)!.toUpperCase() })
const teach = (s: School) => {
  s.teach('tag', 'train', ['a|sea', 'f|cat', 'b|fly|oak'].map(sample), 'train')
  s.teach('tag', 'sealed', ['q|a', 'l|key'].map(sample), 'hidden')
}
test('Intent supports nested, pure data transformations', () => {
  const p: Program = [
    ['where', 'unit', 'kg'],
    ['map', [['get', 'mass']]],
    ['record', { sum: [['sum']], count: [['count']] }],
  ]
  const input = [
    { unit: 'kg', mass: 9 },
    { unit: 'lb', mass: 5 },
    { unit: 'kg', mass: 2 },
  ]
  assert.deepEqual(execute(p, input), { sum: 11, count: 2 })
  assert.equal(input[0].mass, 9)
  assert.equal(execute([['if', 'abc', [['upper']], [['lower']]]], 'abc'), 'ABC')
})
test('invalid instructions, runaway maps and huge outputs are rejected', () => {
  for (const p of [
    [['shell', 'whoami']],
    [['get', null]],
    [['eval']],
    [['split', 2]],
    Array(18).fill(['sum']),
  ])
    assert.throws(() => validate(p))
  assert.throws(() => execute([['map', [['upper']]]], ['a', 'b', 'c'], 2), /budget/)
  assert.throws(() => execute([['replace', 'a', 'b'.repeat(80)]], 'a'.repeat(500)))
  assert.throws(() => execute([['get', 'constructor']], {}))
  assert.throws(() => execute([['multiply', 1e303]], 1e303))
})
test('induction solves unseen cases without a model and can abstain', () => {
  const result = induce(['q|tag', 'p|q|last', 'q|other'].map(sample))
  assert(result.program)
  assert.equal(execute(result.program, 't|u|v|winter'), 'WINTER')
  assert.equal(
    induce(
      [
        { input: 'a', expected: 1 },
        { input: 'b', expected: 2 },
      ],
      { effort: 5 },
    ).program,
    null,
  )
})
test('bad candidate fails holdout and cannot reuse that challenge', () => {
  const s = new School(new Store(), who)
  s.teach('tag', 'train', ['a|abc', 'b|cat', 'c|xyz'].map(sample), 'examples')
  s.teach('tag', 'sealed', ['a|wrong|last', 'z|x|abc'].map(sample), 'hidden')
  const p = s.propose('tag', [['split', '|'], ['at', 1], ['upper']], 'model')
  const trial = s.evaluate('tag', 'last', p.id)
  assert.equal(trial.status, 'rejected')
  assert.equal(s.evaluate('tag', 'second').status, 'abstained')
  assert.equal(s.current('tag'), undefined)
  assert.throws(() => s.teach('tag', 'train', ['z|x|abc'].map(sample), 'leak'))
})
test('verified examples autonomously turn into a reusable program', () => {
  const db = new Store(),
    s = new School(db, who),
    practice = new Practice(s)
  for (const i of ['a|sea', 'f|cat', 'b|fly|oak', 'q|a', 'l|key']) {
    practice.review(exercise, i, sample(i).expected)
  }
  assert.equal(s.apply('tag', 'new|cocoa').output, 'COCOA')
  const pack = db.pack(who),
    dest = new Store()
  dest.restore(who, pack, pack.digest)
  assert.equal(new School(dest, who).apply('tag', 'X|Y|goose').output, 'GOOSE')
})
test('counterexamples quarantine a skill with no safe ancestor', () => {
  const s = new School(new Store(), who)
  teach(s)
  s.evaluate('tag', 'last')
  const r = s.apply('tag', 'oops|q')
  const g = s.grade(r.id, 'unexpected', 'counterexample')
  assert.equal(g.correct, false)
  assert.equal(s.current('tag'), undefined)
  assert.throws(() => s.grade(r.id, 'unexpected', 'twice'))
  assert.throws(() => s.apply('tag', 'other|q'))
})
test('a simpler challenger that loses on later evidence rolls back to the prior version', () => {
  const s = new School(new Store(), who)
  const train = ['abc', 'xyz', 'good'].map((input) => ({ input, expected: input.toUpperCase() }))
  const holds = (a: string[]) =>
    s.teach(
      'code',
      'sealed',
      a.map((input) => ({ input, expected: input.toUpperCase() })),
      'oracle',
    )
  s.teach('code', 'train', train, 'oracle')
  holds(['d', 'ef'])
  const a = s.propose('code', [['trim'], ['upper']], 'teacher')
  const first = s.evaluate('code', 'uppercase trimmed code', a.id).skill!
  const old = s.apply('code', 'old')
  holds(['g', 'hi'])
  const b = s.propose('code', [['upper']], 'candidate')
  const next = s.evaluate('code', 'uppercase trimmed code', b.id).skill!
  assert.equal(next.parent, first.id)
  assert(s.grade(old.id, 'OLD', 'oracle').stale)
  assert.equal(s.current('code')?.id, next.id)
  const r = s.apply('code', ' hi ')
  const g = s.grade(r.id, 'HI', 'operator')
  assert.equal(g.settled, first.id)
  assert.equal(s.apply('code', ' hi ').output, 'HI')
})
test('closed-set dispatch refuses ambiguity and unseen types', () => {
  const s = new School(new Store(), who)
  teach(s)
  s.evaluate('tag', 'last')
  assert.equal(dispatch(s, 'a|b', ['tag']).receipt?.output, 'B')
  assert.equal(dispatch(s, [4], ['tag']).route.state, 'incompatible')
  const practice = new Practice(s)
  for (const x of ['abc', 'b', 'c', 'd', 'ef'])
    practice.review({ ...exercise, contract: 'shout' }, x, x.toUpperCase())
  assert.equal(dispatch(s, 'x|y', ['tag', 'shout']).route.state, 'ambiguous')
})
