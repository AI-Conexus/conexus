import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Answer,
  complianceOf,
  complianceScorer,
  numbersIn,
  parseNumber,
  readAnswer,
  responderTool,
} from './answer.ts'
import type { ModelTurn } from './test-kit.ts'
import { scriptedAgent } from './test-kit.ts'

/** The scored output of an agent whose model follows the script, the way the driver gets it. */
async function outputOf(script: (call: number) => ModelTurn): Promise<unknown> {
  const { agent } = scriptedAgent((_question, call) => script(call))
  const result = await agent.generate('how many?', { returnScorerData: true, maxSteps: 6 })
  return result.scoringData?.output
}

const grade = async (output: unknown) => {
  const { reason } = await complianceScorer.run({ input: [], output, groundTruth: null } as never)
  return { reason: JSON.parse(String(reason)) as { kind: string } }
}

const say = (value: number, text: string): ModelTurn => ({
  tool: 'responder',
  input: { kind: 'count', value, period: '2026-03' },
  then: text,
})

test('a responder call read once, with valid arguments and a text that agrees, is obedient', async () => {
  const output = await outputOf(() => say(7, 'There were 7 late lines.'))
  assert.equal(complianceOf(readAnswer(output)).kind, 'ok')
  const scored = await complianceScorer.run({ input: [], output, groundTruth: null } as never)
  assert.equal(scored.score, 1)
})

test('a text that says another value than the arguments is caught', async () => {
  const output = await outputOf(() => say(7, 'There were 9 late lines.'))
  assert.equal((await grade(output)).reason.kind, 'text_disagrees')
  const scored = await complianceScorer.run({ input: [], output, groundTruth: null } as never)
  assert.equal(scored.score, 0)
})

test('an answer by text only is not obedient', async () => {
  const output = await outputOf(() => ({ text: 'Resposta: 7' }))
  assert.equal((await grade(output)).reason.kind, 'not_called')
})

test('arguments outside the schema are named', async () => {
  const output = await outputOf(() => ({
    tool: 'responder',
    input: { kind: 'count', value: 'seven' },
    then: 'ok',
  }))
  const reading = readAnswer(output)
  assert.equal(complianceOf(reading).kind, 'invalid_args')
})

test('two calls of responder are one too many', async () => {
  const output = [
    {
      id: '1',
      role: 'assistant',
      content: {
        format: 2,
        parts: [
          {
            type: 'tool-invocation',
            toolInvocation: {
              state: 'result',
              toolCallId: 'a',
              toolName: 'responder',
              args: { kind: 'count', value: 1, period: 'p' },
              result: {},
            },
          },
          {
            type: 'tool-invocation',
            toolInvocation: {
              state: 'result',
              toolCallId: 'b',
              toolName: 'responder',
              args: { kind: 'count', value: 2, period: 'p' },
              result: {},
            },
          },
        ],
      },
    },
  ]
  assert.deepEqual(complianceOf(readAnswer(output)), { kind: 'called_more_than_once', times: 2 })
})

test('the tool takes the five answers of the card and the month', () => {
  for (const answer of [
    { kind: 'value', value: 1.5, unit: 'BRL', period: 'p' },
    { kind: 'count', value: 3, period: 'p' },
    { kind: 'list', items: ['a'] },
    { kind: 'month', value: '2026-03' },
    { kind: 'refusal', reason: 'out of role' },
    { kind: 'clarify', question: 'which month?' },
  ]) {
    assert.ok(Answer.safeParse(answer).success)
  }
  assert.equal(Answer.safeParse({ kind: 'count', value: 1.5, period: 'p' }).success, false)
  assert.equal(responderTool.id, 'responder')
})

test('numbers are read in both writings', () => {
  assert.deepEqual(numbersIn('R$ 1.234,50 and 1,234.50, then 7'), [1234.5, 1234.5, 7])
  assert.equal(parseNumber('12'), 12)
  assert.equal(parseNumber('x'), null)
})
