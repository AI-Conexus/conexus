import type { LakeTableProgress } from '@conexus/contracts'
import { LakeRun } from '@conexus/contracts'
import { within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake, RUNNING_ROUND } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

/** The copied tables in one open round, each saying where it is. */
function midRound(progress: readonly (LakeTableProgress | null)[]) {
  const startedAt = new Date(Date.now() - 370_000).toISOString()
  const round = LakeRun.parse({ ...RUNNING_ROUND, startedAt })
  const open = copiedLake(['TGFCAB', 'TGFITE'], { lastRun: round })
  let next = 0
  const tables = open.tables.map((table) => {
    if (table.copy.kind !== 'MARKED') return table
    const lastRun = LakeRun.parse({ ...round, progress: progress[next++] ?? null })
    return { ...table, copy: { ...table.copy, lastRun } }
  })
  return { ...open, tables }
}

test('a seção na rodada aberta: cada tabela diz onde está, e a barra há quanto tempo a rodada corre', async () => {
  const open = midRound([
    { state: 'COPIED', read: 48210 },
    { state: 'COPYING', read: 30000 },
  ])
  const { section } = await openTables(server, { lake: open })
  const view = within(section)
  expect(view.getByText('Copiada · 48.210 linhas')).toBeTruthy()
  expect(view.getByText('Copiando · 30.000 linhas')).toBeTruthy()
  expect(view.getByText(/^Rodando · há 6 min 1\d s$/)).toBeTruthy()
  expect(view.queryByText('Rodando…')).toBeNull()
})

test('a seção na rodada aberta: Na fila, Atualizando o lago e Com erro', async () => {
  const { section } = await openTables(server, {
    lake: midRound([
      { state: 'QUEUED', read: 0 },
      { state: 'UPDATING', read: 7 },
    ]),
  })
  expect(within(section).getByText('Na fila')).toBeTruthy()
  expect(within(section).getByText('Atualizando o lake')).toBeTruthy()
})

test('a seção na rodada aberta: a tabela que falhou diz Com erro e a que o Hub não sabe, Rodando…', async () => {
  const { section } = await openTables(server, {
    lake: midRound([{ state: 'FAILED', read: 3 }, null]),
  })
  expect(within(section).getByText('Com erro')).toBeTruthy()
  expect(within(section).getByText('Rodando…')).toBeTruthy()
})
