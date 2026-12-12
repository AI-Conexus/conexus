import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAnswer } from './answer.ts'
import { call, text } from './output-kit.ts'

test('the answer is the last assistant text, trimmed', () => {
  assert.deepEqual(readAnswer(text('  Resposta: 7 \n')), { via: 'text', text: 'Resposta: 7' })
})

test('an agent that ended with nothing to say answered an empty text, a target with no output answered nothing', () => {
  assert.deepEqual(readAnswer(text('')), { via: 'text', text: '' })
  assert.deepEqual(readAnswer([]), { via: 'none' })
  assert.deepEqual(readAnswer(undefined), { via: 'none' })
})

test('a tool call is not an answer: only the text after it counts', () => {
  assert.deepEqual(readAnswer(call({ sql: 'SELECT 1' }, 'data_read')), { via: 'text', text: '' })
})
