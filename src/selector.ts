import { canonical, terms } from './store.ts'
import type { Context, Model, Action, OpenAIModel } from './model.ts'

/** A choice is just a pointer. The model gets descriptions, never the values to copy.
 * Use only for a retrieval or procedure selection request, never arbitrary open chat.
 */
export function options(ctx: Context) {
  const choices: { label: string; detail: string; action: Action }[] = []
  const words = new Set(terms(ctx.goal))
  const common = new Set([
    'from',
    'with',
    'and',
    'the',
    'this',
    'that',
    'your',
    'which',
    'input',
    'output',
    'return',
    'only',
    'each',
    'into',
    'have',
    'using',
    'use',
    'after',
    'before',
    'value',
  ])
  for (const m of ctx.memories.hits)
    if (m.kind === 'fact') {
      choices.push({
        label: 'record_' + choices.length,
        detail: 'Exact record for ' + m.key,
        action: { op: 'cite', memory: m.id },
      })
    }
  for (const skill of ctx.skills)
    if (skill.compatible) {
      // Shape alone is insufficient in open-ended use. Require a name or descriptive evidence.
      const nameMatch = terms(skill.contract).every((w) => words.has(w))
      const overlap = terms(skill.description).filter((w) => w.length >= 3 && !common.has(w) && words.has(w))
      if (!nameMatch && overlap.length < 2) continue
      choices.push({
        label: 'use_' + skill.contract,
        detail: skill.description,
        action: { op: 'perform', contract: skill.contract, version: skill.version },
      })
    }
  return choices
}
export function selector(model: OpenAIModel): Model {
  return {
    id: 'select/' + model.id,
    async decide(ctx, signal) {
      const choices = options(ctx)
      const stop: Action = { op: 'abstain', reason: 'No supported answer selected.' }
      if (choices.length === 0 || ctx.observations.some((e) => e.op === 'rejected')) return stop
      const schema = {
        type: 'object',
        properties: { choice: { type: 'string', enum: [...choices.map((c) => c.label), 'skip'] } },
        required: ['choice'],
        additionalProperties: false,
      }
      const menu = choices.map((c) => c.label + ' = ' + c.detail).join('\n')
      const reply = (await model.complete(
        [
          {
            role: 'system',
            content:
              'Select a matching tool or record. Return its exact name in choice. Choose skip if no choice applies.',
          },
          {
            role: 'user',
            content: 'Request: ' + ctx.goal + '\nInput: ' + canonical(ctx.input) + '\nChoices:\n' + menu,
          },
        ],
        signal,
        { type: 'json_schema', json_schema: { name: 'selector', strict: true, schema } },
      )) as { choice: string }
      return choices.find((c) => c.label === reply?.choice)?.action ?? stop
    },
  }
}
