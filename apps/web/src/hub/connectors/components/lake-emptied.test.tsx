import { LakeRun, LakeTablesOfConnection } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake, RUNNING_ROUND } from '../utils/test-lake-fixtures.ts'

const server = hubServer()
const ASK = 'Está vazia mesmo'
const SENTENCE =
  'Sankhya devolveu uma tabela sem nenhuma linha. O lake guardou as linhas dela e atualizou as outras tabelas. A próxima rodada lê de novo.'

const REFUSED = LakeRun.parse({
  id: '00000000-0000-4000-8000-0000000000a3',
  startedAt: '2026-11-24T10:00:00.000Z',
  endedAt: '2026-11-24T10:05:00.000Z',
  whole: false,
  attempt: 1,
  retryAt: null,
  outcome: 'ERROR',
  code: 'COPY_SOURCE_EMPTIED',
  failedTable: 'sankhya__tgfite',
  hiddenTable: false,
  changedColumn: null,
  system: null,
  read: 10,
  written: 10,
  machine: null,
})

/** Two copied tables of a round that kept the second one's rows. */
function refused(lastRun: LakeRun = REFUSED) {
  const lake = copiedLake(['TGFCAB', 'TGFITE'], { lastRun })
  return LakeTablesOfConnection.parse({
    ...lake,
    tables: lake.tables.map((table) =>
      table.copy.kind === 'MARKED'
        ? { ...table, copy: { ...table.copy, lastRun: REFUSED } }
        : table,
    ),
  })
}

test('o botão sai só na tabela que voltou vazia, pergunta antes e pede aquela tabela', async () => {
  const { section, sent } = await openTables(server, { mayManage: true, lake: refused() })
  expect(within(section).getAllByText(SENTENCE)).toHaveLength(2)
  expect(within(section).getAllByRole('button', { name: ASK })).toHaveLength(1)
  const button = within(section).getByRole('button', { name: ASK })
  expect(button.closest('li')?.textContent).toContain('Itens das notas')

  fireEvent.click(button)
  const dialog = await screen.findByRole('alertdialog', {
    name: 'Esvaziar Itens das notas no lake?',
  })
  expect(dialog.textContent).toContain(
    'O Conexus lê a tabela de novo agora. Se ela vier vazia outra vez, as linhas dela saem do lake.',
  )
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent.filter((one) => one.method !== 'GET')).toHaveLength(0)

  fireEvent.click(within(section).getByRole('button', { name: ASK }))
  fireEvent.click(await screen.findByRole('button', { name: 'Esvaziar no lake' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  const writes = sent.filter((one) => one.method !== 'GET')
  expect(writes.map((one) => one.body)).toEqual([{ whole: false, mayEmpty: 'TGFITE' }])
})

test('quem não gerencia as cópias vê o botão desligado e ele não abre nada', async () => {
  const { section, sent } = await openTables(server, { mayManage: false, lake: refused() })
  expect(within(section).getAllByText(SENTENCE)).toHaveLength(2)
  const button = within(section).getByRole('button', { name: ASK })
  expect(button).toHaveProperty('disabled', true)
  fireEvent.click(button)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(sent.filter((one) => one.method !== 'GET')).toHaveLength(0)
})

test('com uma rodada aberta o botão fica desligado', async () => {
  const { section } = await openTables(server, { mayManage: true, lake: refused(RUNNING_ROUND) })
  const button = within(section).queryByRole('button', { name: ASK })
  expect(button === null || button.hasAttribute('disabled')).toBe(true)
})
