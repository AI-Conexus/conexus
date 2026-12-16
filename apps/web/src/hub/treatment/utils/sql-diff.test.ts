import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sqlDiff } from './sql-diff.ts'

// The proposal's difference reads lines as a person sees them: a line end written as CRLF on one
// side and LF on the other is the same line, and the file's last line end adds no blank line.

test('CRLF de um lado e LF do outro não mudam nenhuma linha', () => {
  const lines = sqlDiff('select nunota\r\nfrom bronze.notas', 'select nunota\nfrom bronze.notas')
  assert.deepEqual(
    lines.map((line) => line.kind),
    ['same', 'same'],
  )
})

test('a quebra de linha no fim do SQL não vira uma linha em branco nova', () => {
  const lines = sqlDiff(null, 'select nunota\nfrom bronze.notas\n')
  assert.deepEqual(
    lines.map((line) => line.text),
    ['select nunota', 'from bronze.notas'],
  )
})
