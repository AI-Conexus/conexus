import { LakeCopyRun, LakeRun, LakeTablesOfConnection } from '@conexus/hub-api'
import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../platform/test-hub.tsx'
import { copiedLake } from './lake-fixtures.ts'
import { openTables } from './test-lake.tsx'

// Decision 1a of #1943: a round that stopped on one table leaves the tables it copied up to date.
const server = hubServer()

const STOPPED = LakeRun.parse({
  id: '00000000-0000-4000-8000-0000000000b1',
  startedAt: '2026-12-09T11:01:00.000Z',
  endedAt: '2026-12-09T11:05:00.000Z',
  whole: false,
  attempt: 1,
  retryAt: null,
  outcome: 'ERROR',
  code: 'COPY_COLUMN_TYPE_CHANGED',
  failedTable: 'sankhya_tgfite',
  hiddenTable: false,
  system: null,
  changedColumn: {
    name: 'QTDNEG',
    from: { type: 'bigint', decimal: null },
    to: { type: 'numeric', decimal: { precision: 12, scale: 2 } },
  },
  read: 10,
  written: 10,
  machine: null,
})

function stoppedLake() {
  const lake = copiedLake(['TGFCAB', 'TGFITE'], { lastRun: STOPPED })
  return LakeTablesOfConnection.parse({
    ...lake,
    tables: lake.tables.map((table) =>
      table.copy.kind === 'MARKED'
        ? { ...table, copy: { ...table.copy, lastRun: STOPPED } }
        : table,
    ),
  })
}

function line(name: string, label: string, state: string) {
  return {
    id: `00000000-0000-4000-8000-00000000010${name.length % 10}`,
    name,
    label,
    state,
    read: 10,
    startedAt: null,
    endedAt: null,
    totals: null,
  }
}

function roundOf(cab: 'COPIED' | 'NOT_REACHED') {
  return LakeCopyRun.parse({
    run: STOPPED,
    tables: [
      line('sankhya_tgfcab', 'Notas e pedidos', cab),
      line('sankhya_tgfite', 'Itens das notas', 'FAILED'),
    ],
  })
}

function rowOf(section: HTMLElement, label: string) {
  const row = within(section).getByLabelText(label).closest('li')
  if (row === null) throw new Error(`the row of ${label}`)
  return within(row)
}

async function open(cab: 'COPIED' | 'NOT_REACHED') {
  const lake = stoppedLake()
  const { section } = await openTables(server, { mayManage: true, lake, rounds: [roundOf(cab)] })
  await screen.findAllByText('Com erro')
  return section
}

test('a tabela que a rodada copiou fica Em dia, sem a frase da tabela em que a rodada parou', async () => {
  const section = await open('COPIED')
  const notes = rowOf(section, 'Notas e pedidos')
  expect(await notes.findByText('Em dia')).toBeTruthy()
  expect(notes.queryByText('Com erro')).toBeNull()
  expect(notes.queryByText(/mudou de tipo/)).toBeNull()
  const items = rowOf(section, 'Itens das notas')
  expect(items.getByText('Com erro')).toBeTruthy()
  expect(items.getByText(/mudou de tipo/)).toBeTruthy()
})

test('a tabela que a rodada não alcançou continua Com erro, com a frase', async () => {
  const section = await open('NOT_REACHED')
  const notes = rowOf(section, 'Notas e pedidos')
  expect(notes.getByText('Com erro')).toBeTruthy()
  expect(notes.getByText(/mudou de tipo/)).toBeTruthy()
})
