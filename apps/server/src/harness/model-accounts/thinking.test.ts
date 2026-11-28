import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Effort, ModelId } from '@conexus/hub-api'
import { getModelReasoningOptions, PROVIDER_REGISTRY } from '@mastra/core/llm'
import { effortFor, effortsOf } from './public.ts'
import { GROQ_MODEL } from './test-defaults.ts'

function levels(model: string) {
  return effortsOf(ModelId.parse(model))
}

// Each provider's models take three, four or five levels, as Mastra lists them per model; "Desligado"
// leads only where the model can stop reasoning.
test('Anthropic: os níveis de cada modelo são os que o Mastra lista para ele', () => {
  assert.deepEqual(levels('anthropic/claude-opus-4-5'), ['off', 'low', 'medium', 'high'])
  assert.deepEqual(levels('anthropic/claude-sonnet-4-6'), ['off', 'low', 'medium', 'high', 'max'])
  assert.deepEqual(levels('anthropic/claude-opus-4-7'), [
    'off',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
  ])
  assert.deepEqual(
    levels('anthropic/claude-sonnet-4-5'),
    ['off', 'low', 'medium', 'high', 'xhigh'],
    'a budget only: one level per budget of Mastra Code',
  )
})

test('OpenAI: os níveis de cada modelo são os que o Mastra lista para ele', () => {
  assert.deepEqual(levels('openai/gpt-5'), ['low', 'medium', 'high'], 'no `none`: always reasons')
  assert.deepEqual(levels('openai/gpt-5.1'), ['off', 'low', 'medium', 'high'])
  assert.deepEqual(levels('openai/gpt-5.2-pro'), ['medium', 'high', 'xhigh'])
  assert.deepEqual(levels('openai/gpt-5.6'), ['off', 'low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(levels('openai/o3'), ['low', 'medium', 'high'])
  assert.deepEqual(levels('openai/gpt-5-pro'), ['high'])
  assert.deepEqual(levels('openai/gpt-4o'), ['off'], 'no reasoning control')
})

test('Google: os níveis de cada modelo são os que o Mastra lista para ele', () => {
  assert.deepEqual(levels('google/gemini-2.5-flash'), ['off', 'low', 'medium', 'high'])
  assert.deepEqual(levels('google/gemini-2.5-pro'), ['low', 'medium', 'high'], 'budget from 128')
  assert.deepEqual(levels('google/gemini-3.1-pro-preview'), ['low', 'medium', 'high'])
  assert.deepEqual(levels('google/gemini-3.1-flash-image'), ['high'])
  assert.deepEqual(levels('google/gemma-4-31b-it'), ['off'], 'a toggle only names no level')
})

test('em todo modelo da Anthropic, OpenAI e Google que lista níveis, os níveis oferecidos são exatamente os listados na escala da conversa', () => {
  const scale: readonly string[] = Effort.options
  for (const provider of ['anthropic', 'openai', 'google'] as const) {
    for (const name of PROVIDER_REGISTRY[provider].models) {
      const model = `${provider}/${name}`
      const listed = (getModelReasoningOptions(model) ?? []).flatMap((option) =>
        option.type === 'effort' ? option.values : [],
      )
      if (!listed.some((value) => scale.includes(value) && value !== 'off')) continue
      const offered = levels(model).filter((level) => level !== 'off')
      assert.deepEqual(
        offered,
        scale.filter((level) => level !== 'off' && listed.includes(level)),
        model,
      )
    }
  }
})

test('o nível com que a conversa começa é o guardado, o mais alto aceito abaixo dele, ou o mais baixo do modelo', () => {
  function model(name: string) {
    return ModelId.parse(name)
  }
  assert.equal(effortFor(model('anthropic/claude-sonnet-4-5'), 'high'), 'high')
  assert.equal(effortFor(model('openai/gpt-5'), 'max'), 'high')
  assert.equal(effortFor(model('openai/gpt-5'), 'off'), 'low')
  assert.equal(effortFor(model(GROQ_MODEL), 'high'), 'off')
})

test('Gemini sob o nome do CLIProxy é um modelo só: oferece os níveis que o pedido provado liga (14.2, critério 20)', () => {
  assert.deepEqual(levels('google/gemini-3.8-flash-high'), ['off', 'low', 'medium', 'high'])
  assert.deepEqual(levels('google/gemini-3-flash'), ['off'], 'a name with no level asks none')
  assert.equal(effortFor(ModelId.parse('google/gemini-3.8-flash-high'), 'medium'), 'medium')
})
