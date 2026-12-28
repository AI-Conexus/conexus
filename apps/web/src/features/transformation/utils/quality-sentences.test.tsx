import { expect, test } from 'vitest'
import { built, failed, venda } from '../test-hub.tsx'
import { endOf, match, versionView } from '../test-tests.ts'
import { noticeOf } from './quality-sentences.ts'

// What the table page and the treatment page both say of the last run that did not simply swap the
// table: one owner of the branch (a failed run is said once, as a failure; otherwise a note).
const HELD = {
  lastRun: { status: 'HELD' as const, tests: [], at: '2026-11-26T18:00:00.000Z' },
  tests: [versionView(match({ kind: 'COUNT' }), endOf('FAIL', 1))],
  lastBuiltAt: '2026-11-26T17:05:00.000Z',
}

test('uma rodada que caiu é uma falha, dita uma vez', () => {
  const table = venda({ lastRun: failed('TREAT_ENGINE_FAILED') })
  expect(noticeOf(table, [table])).toEqual({
    kind: 'failed',
    text: expect.stringMatching(/^A última execução falhou: /),
  })
})

test('uma troca que caiu é uma falha, não uma nota', () => {
  const table = venda({ lastRun: failed('TREAT_SWAP_FAILED') })
  expect(noticeOf(table, [table])?.kind).toBe('failed')
})

test('uma rodada retida é uma nota que diz o que a retém', () => {
  const table = venda(HELD)
  expect(noticeOf(table, [table])).toEqual({
    kind: 'note',
    text: 'Travada: segue a versão das 14:05 · Conferência: Falhou: o número não bateu',
  })
})

test('uma rodada que trocou a tabela não tem aviso', () => {
  const table = venda({ lastRun: built() })
  expect(noticeOf(table, [table])).toBeNull()
})
