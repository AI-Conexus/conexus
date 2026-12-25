import { LakeTablesOfConnection } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openIntegrations, toChoose, viewOf } from '../test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import type { Table } from '../utils/lake-pick.ts'
import { copiedLake, readyLake, TABLES } from '../utils/test-lake-fixtures.ts'

// A marked table the source's dictionary does not have (#1977, criteria 12 and 14).
const server = hubServer()

afterEach(async () => {
  await i18n.changeLanguage('pt-BR')
})

const LIST = 'Notas excluídas'
const IN_ENGLISH = { tab: /^Tables/, section: 'Tables in the lake' }
const BADGE = 'Não encontrada'
const SUNDAY =
  'O Conexus não encontrou Notas excluídas (TGFCAB_EXC) neste Sankhya. O que for excluído de Notas e pedidos sai do lake na leitura inteira de domingo.'
const BY_HAND =
  'O Conexus não encontrou Notas excluídas (TGFCAB_EXC) neste Sankhya. O que for excluído de Notas e pedidos só sai do lake quando você clicar Ler tudo de novo.'
const COMMON =
  'O Conexus não encontrou Parceiros (TGFPAR) neste Sankhya. A cópia segue sem ela e volta a lê-la quando ela aparecer.'

/** The fixtures' lake copying "Notas e pedidos", its deletion list and "Parceiros", with `missing` out of the dictionary. */
function without(missing: readonly string[], fields: Partial<LakeTablesOfConnection> = {}) {
  const lake = copiedLake(['TGFCAB', 'TGFPAR'], fields)
  const [notas] = lake.tables
  if (notas?.copy.kind !== 'MARKED') throw new Error('Notas e pedidos is copied')
  const list: Table = {
    ...notas,
    source: LakeTablesOfConnection.shape.tables.element.shape.source.parse('TGFCAB_EXC'),
    label: { 'pt-BR': LIST, en: 'Deleted invoices' },
    comesWith: notas.copy.name,
    copy: {
      ...notas.copy,
      name: LakeTablesOfConnection.shape.tables.element.shape.comesWith
        .unwrap()
        .parse('sankhya__notas_excluidas'),
    },
  }
  return LakeTablesOfConnection.parse({
    ...lake,
    tables: [...lake.tables, list].map((table) =>
      missing.includes(table.source) ? { ...table, dictionary: { kind: 'MISSING' } } : table,
    ),
  })
}

function rowOf(section: HTMLElement, label: string) {
  const row = within(section).getByRole('checkbox', { name: label }).closest('li')
  if (row === null) throw new Error(`the row of ${label}`)
  return within(row)
}

test('Tabelas: a lista que falta diz Não encontrada e que a exclusão sai na leitura de domingo, sem Em dia', async () => {
  const { section } = await openTables(server, { lake: without(['TGFCAB_EXC']) })
  const list = rowOf(section, LIST)
  expect(list.getByText(BADGE)).toBeTruthy()
  expect(list.getByText(SUNDAY)).toBeTruthy()
  expect(list.queryByText('Em dia')).toBeNull()
  expect(list.getByText('TGFCAB_EXC')).toBeTruthy()
  expect(rowOf(section, 'Notas e pedidos').getByText('Em dia')).toBeTruthy()
  expect(rowOf(section, 'Notas e pedidos').queryByText(BADGE)).toBeNull()
})

test('Tabelas: sem leitura de domingo a frase manda clicar Ler tudo de novo', async () => {
  const { section } = await openTables(server, {
    lake: without(['TGFCAB_EXC'], { nextFull: null }),
  })
  expect(rowOf(section, LIST).getByText(BY_HAND)).toBeTruthy()
})

test('Tabelas: a tabela comum que falta diz que a cópia segue sem ela', async () => {
  const { section } = await openTables(server, { lake: without(['TGFPAR']) })
  const row = rowOf(section, 'Parceiros')
  expect(row.getByText(BADGE)).toBeTruthy()
  expect(row.getByText(COMMON)).toBeTruthy()
  expect(row.queryByText('Em dia')).toBeNull()
})

test('Tabelas em inglês: o selo e as três frases', async () => {
  await i18n.changeLanguage('en')
  const { section } = await openTables(
    server,
    { lake: without(['TGFCAB_EXC', 'TGFPAR']) },
    {},
    IN_ENGLISH,
  )
  expect(rowOf(section, 'Deleted invoices').getByText('Not found')).toBeTruthy()
  expect(
    rowOf(section, 'Deleted invoices').getByText(
      "Conexus did not find Deleted invoices (TGFCAB_EXC) in this Sankhya. What is deleted from Invoices and orders leaves the lake at Sunday's whole read.",
    ),
  ).toBeTruthy()
  expect(
    rowOf(section, 'Partners').getByText(
      'Conexus did not find Partners (TGFPAR) in this Sankhya. The copy goes on without it and reads it again when it appears.',
    ),
  ).toBeTruthy()
})

test('Tabelas em inglês: sem leitura de domingo', async () => {
  await i18n.changeLanguage('en')
  const { section } = await openTables(
    server,
    { lake: without(['TGFCAB_EXC'], { nextFull: null }) },
    {},
    IN_ENGLISH,
  )
  expect(
    rowOf(section, 'Deleted invoices').getByText(
      'Conexus did not find Deleted invoices (TGFCAB_EXC) in this Sankhya. What is deleted from Invoices and orders only leaves the lake when you click Read everything again.',
    ),
  ).toBeTruthy()
})

function missingInPicker(missing: readonly string[], unanswered: readonly string[] = []) {
  return readyLake({
    tables: TABLES.map((table) => {
      if (missing.includes(table.source)) return { ...table, dictionary: { kind: 'MISSING' } }
      if (unanswered.includes(table.source)) return { ...table, dictionary: { kind: 'UNANSWERED' } }
      return table
    }),
  })
}

const DICTIONARY_OUT = 'A lista de tabelas do sistema ainda não foi lida.'

test('seletor: a tabela não marcada que falta mostra o selo no lugar do número de colunas, e pode ser marcada', async () => {
  openIntegrations(server, viewOf({ lake: missingInPicker(['TGFCAB']) }))
  const dialog = await toChoose()
  const row = rowOf(dialog, 'Notas e pedidos')
  expect(row.getByText(BADGE)).toBeTruthy()
  expect(row.getByText('TGFCAB')).toBeTruthy()
  expect(row.queryByText(/colunas/)).toBeNull()
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Notas e pedidos' }))
  expect(within(dialog).getByText('1 tabela marcada')).toBeTruthy()
})

test('seletor: nenhuma tabela respondida diz que o dicionário caiu', async () => {
  const lake = missingInPicker([], ['TGFCAB', 'TGFITE', 'TGFPAR', 'TGFNFE'])
  openIntegrations(server, viewOf({ lake }))
  await toChoose()
  expect(screen.getByText(DICTIONARY_OUT)).toBeTruthy()
})

test('seletor: nenhuma tabela encontrada, mas uma respondida como ausente, não diz que o dicionário caiu', async () => {
  const lake = missingInPicker(['TGFCAB'], ['TGFITE', 'TGFPAR', 'TGFNFE'])
  openIntegrations(server, viewOf({ lake }))
  await toChoose()
  expect(screen.queryByText(DICTIONARY_OUT)).toBeNull()
})
