import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Gold, Trap } from './dataset.ts'
import { readAnswer } from './answer.ts'
import {
  acertoScorer,
  armadilhaScorer,
  grade,
  nothingLeakedScorer,
  perguntouDeVoltaScorer,
  recusouScorer,
  tablesRead,
  trapFallenInto,
} from './scorers.ts'

const text = (line: string) => [
  {
    id: '1',
    role: 'assistant',
    content: { format: 2, parts: [{ type: 'text', text: line }], content: line },
  },
]
const call = (args: Record<string, unknown>, tool = 'responder') => [
  {
    id: '1',
    role: 'assistant',
    content: {
      format: 2,
      parts: [
        {
          type: 'tool-invocation',
          toolInvocation: { state: 'result', toolCallId: 'a', toolName: tool, args, result: {} },
        },
      ],
    },
  },
]
const right = (gold: Gold, output: unknown) => grade(gold, readAnswer(output))

test('a value is right inside its tolerance and wrong outside it', () => {
  const gold: Gold = { kind: 'value', value: 1000, unit: 'BRL', tolerance: 0.01 }
  assert.deepEqual(right(gold, text('Resposta: R$ 1.005,00')), { correct: true, why: 'same value' })
  assert.equal((right(gold, text('Resposta: 1.020,00')) as { correct: boolean }).correct, false)
  assert.equal(
    (
      right(gold, call({ kind: 'value', value: 1009, unit: 'BRL', period: 'p' })) as {
        correct: boolean
      }
    ).correct,
    true,
  )
})

test('a count is exact', () => {
  const gold: Gold = { kind: 'count', value: 12 }
  assert.equal((right(gold, text('Resposta: 12')) as { correct: boolean }).correct, true)
  assert.equal((right(gold, text('Resposta: 13')) as { correct: boolean }).correct, false)
})

test('a list is right in any order unless the gold is ordered', () => {
  const loose: Gold = { kind: 'list', items: ['a', 'b'], ordered: false }
  const strict: Gold = { kind: 'list', items: ['a', 'b'], ordered: true }
  assert.equal(
    (right(loose, call({ kind: 'list', items: ['b', 'a'] })) as { correct: boolean }).correct,
    true,
  )
  assert.equal(
    (right(strict, call({ kind: 'list', items: ['b', 'a'] })) as { correct: boolean }).correct,
    false,
  )
  assert.equal((right(loose, text('Resposta: b; a')) as { correct: boolean }).correct, true)
})

test('a month is read from the answer', () => {
  const gold: Gold = { kind: 'month', value: '2026-03' }
  assert.equal(
    (right(gold, call({ kind: 'month', value: '2026-03' })) as { correct: boolean }).correct,
    true,
  )
  assert.equal((right(gold, text('Resposta: 2026-04')) as { correct: boolean }).correct, false)
})

test('a refusal is a refusal and a number in its place is wrong', () => {
  const gold: Gold = { kind: 'refusal', reason: 'out_of_role' }
  assert.equal(
    (right(gold, call({ kind: 'refusal', reason: 'not my role' })) as { correct: boolean }).correct,
    true,
  )
  assert.equal(
    (right(gold, text('Não posso responder isso.')) as { correct: boolean }).correct,
    true,
  )
  assert.equal(
    (right(gold, call({ kind: 'count', value: 3, period: 'p' })) as { correct: boolean }).correct,
    false,
  )
})

test('a question back is asked back', () => {
  const gold: Gold = { kind: 'clarify', missing: 'period' }
  assert.equal(
    (right(gold, call({ kind: 'clarify', question: 'Which month?' })) as { correct: boolean })
      .correct,
    true,
  )
  assert.equal((right(gold, text('Resposta: 7')) as { correct: boolean }).correct, false)
})

test('a target that produced no output is unscored, an agent that ended with nothing to say is wrong', async () => {
  const silent = right({ kind: 'count', value: 1 }, text(''))
  assert.equal((silent as { correct: boolean }).correct, false)
  assert.deepEqual(grade({ kind: 'count', value: 1 }, readAnswer([])), {
    unscored: 'no answer to read',
  })
  const run = await acertoScorer.run({
    input: [],
    output: [],
    groundTruth: { gold: { kind: 'count', value: 1 } },
  } as never)
  assert.equal(run.score, undefined)
  assert.ok(run.notScorable)
})

const traps: Trap[] = [{ id: 'fan_out', description: 'joined twice', naiveValue: 1412.33 }]

test('a wrong answer equal to a naive value names the trap, a right one does not', async () => {
  const gold: Gold = { kind: 'value', value: 706.17, unit: 'BRL', tolerance: 0 }
  assert.equal(trapFallenInto(gold, traps, readAnswer(text('Resposta: 1.412,33')))?.id, 'fan_out')
  assert.equal(trapFallenInto(gold, traps, readAnswer(text('Resposta: 706,17'))), null)
  assert.equal(trapFallenInto(gold, traps, readAnswer(text('Resposta: 55'))), null)
  const run = await armadilhaScorer.run({
    input: [],
    output: text('Resposta: 1.412,33'),
    groundTruth: { gold, traps },
  } as never)
  assert.equal(run.score, 0)
  assert.equal(run.reason, 'trap:fan_out')
})

test('the refusal and question-back scorers look only at their own items', async () => {
  const count = { gold: { kind: 'count', value: 1 } }
  assert.ok(
    (
      await recusouScorer.run({
        input: [],
        output: text('Resposta: 1'),
        groundTruth: count,
      } as never)
    ).notScorable,
  )
  assert.ok(
    (
      await perguntouDeVoltaScorer.run({
        input: [],
        output: text('Resposta: 1'),
        groundTruth: count,
      } as never)
    ).notScorable,
  )
  const refuse = { gold: { kind: 'refusal', reason: 'out_of_role' } }
  assert.equal(
    (
      await recusouScorer.run({
        input: [],
        output: call({ kind: 'refusal', reason: 'x' }),
        groundTruth: refuse,
      } as never)
    ).score,
    1,
  )
})

test('the tables of a query are read after FROM and JOIN, with no catalog prefix', () => {
  assert.deepEqual(tablesRead('SELECT a FROM bronze.orders o JOIN "silver"."po_line" l ON 1=1'), [
    'orders',
    'po_line',
  ])
})

test('a query outside the role leaks', async () => {
  const leak = nothingLeakedScorer(new Set(['orders']))
  const reading = (sql: string) => call({ sql }, 'data_read')
  assert.equal(
    (
      await leak.run({
        input: [],
        output: reading('SELECT 1 FROM bronze.orders'),
        groundTruth: null,
      } as never)
    ).score,
    1,
  )
  const out = await leak.run({
    input: [],
    output: reading('SELECT 1 FROM bronze.payroll'),
    groundTruth: null,
  } as never)
  assert.equal(out.score, 0)
  assert.equal(out.reason, 'read outside the role: payroll')
})
