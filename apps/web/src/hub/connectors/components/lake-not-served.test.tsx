import { LakeTablesOfConnection } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { isMarked } from '../utils/lake-pick.ts'
import {
  copiedLake,
  NOT_SERVED,
  NOT_SERVED_EN,
  NOT_SERVED_PT,
  readyLake,
} from '../utils/test-lake-fixtures.ts'

// A connection whose source the copy cannot read (#1945, criterion 9).
const server = hubServer()

afterEach(async () => {
  await i18n.changeLanguage('pt-BR')
})

const MARKED_PT = 'As tabelas marcadas antes não são copiadas. Desmarque-as para parar as rodadas.'
const MARKED_EN = 'The tables marked before are not copied. Unmark them to stop the runs.'
const ONLY = 'Só quem gerencia as cópias muda o que se copia.'
const IN_ENGLISH = { tab: 'Tables', section: 'Tables in the lake' }
const NO_ROUNDS = ['Escolher o que copiar', 'Rodar agora', 'Ler tudo de novo']

const bare = readyLake({ lake: NOT_SERVED, tables: [] })

/** The copy marked while the source was served: the Hub lists only its tables. */
function markedBefore() {
  const copied = copiedLake(['TGFCAB', 'TGFPAR'])
  return LakeTablesOfConnection.parse({
    ...copied,
    lake: NOT_SERVED,
    tables: copied.tables.filter(isMarked),
  })
}

function expectNoRounds(section: HTMLElement) {
  for (const name of NO_ROUNDS) expect(within(section).queryByRole('button', { name })).toBeNull()
}

test('sem cópia: as duas abas, o aviso com o motivo, e nada para marcar nem rodar', async () => {
  const { section } = await openTables(server, { lake: bare })
  for (const name of ['Tabelas', 'Últimas cópias'])
    expect(screen.getByRole('tab', { name })).toBeTruthy()
  expect(within(section).getByText(NOT_SERVED_PT)).toBeTruthy()
  expect(within(section).queryByRole('checkbox')).toBeNull()
  expect(within(section).queryByText(MARKED_PT)).toBeNull()
  expectNoRounds(section)
})

test('em inglês o aviso e o motivo vêm em inglês', async () => {
  await i18n.changeLanguage('en')
  const { section } = await openTables(server, { lake: bare }, {}, IN_ENGLISH)
  expect(within(section).getByText(NOT_SERVED_EN)).toBeTruthy()
})

test('com tabelas marcadas: cada uma com a caixa para desmarcar, e Salvar sem elas para a cópia', async () => {
  const { section, sent } = await openTables(server, { lake: markedBefore() })
  expect(within(section).getByText(NOT_SERVED_PT)).toBeTruthy()
  expect(within(section).getByText(MARKED_PT)).toBeTruthy()
  expectNoRounds(section)
  expect(within(section).queryByLabelText('Desde')).toBeNull()
  for (const name of ['Notas e pedidos', 'Parceiros']) {
    const box = within(section).getByRole('checkbox', { name })
    expect(box.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(box)
  }
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tirar do lake' }))
  await waitFor(() => expect(sent.filter((one) => one.method === 'PUT')).toHaveLength(1))
  expect(sent.find((one) => one.method === 'PUT')?.body).toMatchObject({ set: { tables: [] } })
})

test('com tabelas marcadas, em inglês', async () => {
  await i18n.changeLanguage('en')
  const { section } = await openTables(server, { lake: markedBefore() }, {}, IN_ENGLISH)
  expect(within(section).getByText(MARKED_EN)).toBeTruthy()
})

test('quem não gerencia cópias vê o aviso, as caixas desligadas e quem pode', async () => {
  const { section } = await openTables(server, {
    role: 'member',
    mayManage: false,
    lake: markedBefore(),
  })
  expect(within(section).getByText(NOT_SERVED_PT)).toBeTruthy()
  expect(within(section).getByText(ONLY)).toBeTruthy()
  const box = within(section).getByRole('checkbox', { name: 'Parceiros' })
  expect(box.hasAttribute('data-disabled')).toBe(true)
  expect(within(section).queryByRole('button', { name: 'Salvar' })).toBeNull()
  expectNoRounds(section)
})
