import { LakeTablesOfConnection } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake, TABLES } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const LINE = 'Vem junto com Notas e pedidos: é por ela que o que o Sankhya exclui sai do lake.'
const LIST = 'Notas excluídas'

/** The fixtures' lake with the deletion list of "Notas e pedidos", copying `sources`. */
function withList(sources: readonly string[]) {
  const list = LakeTablesOfConnection.shape.tables.element.parse({
    ...TABLES[0],
    source: 'TGFCAB_EXC',
    label: { 'pt-BR': LIST, en: LIST },
    comesWith: 'sankhya__tgfcab',
    copy: { kind: 'UNMARKED', suggested: 'sankhya__notas_excluidas' },
  })
  const lake = copiedLake(sources)
  const copy = sources.includes('TGFCAB_EXC') ? copiedLake(['TGFCAB']).tables[0]?.copy : undefined
  const own = copy?.kind === 'MARKED' ? { ...copy, name: 'sankhya__notas_excluidas' } : list.copy
  return LakeTablesOfConnection.parse({
    ...lake,
    tables: [...lake.tables, { ...list, copy: own }],
  })
}

function box(section: HTMLElement, name: string) {
  const found = within(section).getByRole('checkbox', { name })
  return {
    found,
    checked: found.getAttribute('aria-checked') === 'true',
    locked: found.getAttribute('aria-disabled') === 'true' || found.hasAttribute('data-disabled'),
  }
}

test('marcar a tabela marca e trava a lista dela, com a linha que diz por quê; Salvar manda as duas', async () => {
  const { section, sent } = await openTables(server, { lake: withList(['TGFITE']) })
  fireEvent.click(within(section).getByRole('button', { name: /^Outras tabelas do Sankhya/ }))
  await within(section).findByRole('checkbox', { name: LIST })
  expect(box(section, LIST)).toMatchObject({ checked: false, locked: false })
  expect(within(section).queryByText(LINE)).toBeNull()

  fireEvent.click(box(section, 'Notas e pedidos').found)
  expect(box(section, LIST)).toMatchObject({ checked: true, locked: true })
  expect(within(section).getByText(LINE)).toBeTruthy()

  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(sent.some((one) => one.method === 'PUT')).toBe(true))
  expect(sent.find((one) => one.method === 'PUT')?.body).toMatchObject({
    set: {
      tables: [
        { source: 'TGFCAB', name: 'sankhya__tgfcab' },
        { source: 'TGFITE', name: 'sankhya__tgfite' },
        { source: 'TGFCAB_EXC', name: 'sankhya__notas_excluidas' },
      ],
    },
  })
})

test('desmarcar a tabela copiada tira a lista junto, e a confirmação nomeia as duas', async () => {
  const { section, sent } = await openTables(server, {
    lake: withList(['TGFCAB', 'TGFITE', 'TGFCAB_EXC']),
  })
  expect(box(section, LIST)).toMatchObject({ checked: true, locked: true })
  expect(within(section).getByText(LINE)).toBeTruthy()

  fireEvent.click(box(section, 'Notas e pedidos').found)
  expect(box(section, LIST)).toMatchObject({ checked: false, locked: false })
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Tirar 2 tabelas do lake?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tirar do lake' }))
  await waitFor(() => expect(sent.some((one) => one.method === 'PUT')).toBe(true))
  expect(sent.find((one) => one.method === 'PUT')?.body).toMatchObject({
    set: { tables: [{ source: 'TGFITE' }] },
  })
})

test('a lista de uma tabela que o lago não copia marca-se sozinha', async () => {
  const { section } = await openTables(server, { lake: withList(['TGFITE']) })
  fireEvent.click(within(section).getByRole('button', { name: /^Outras tabelas do Sankhya/ }))
  fireEvent.click(await within(section).findByRole('checkbox', { name: LIST }))
  expect(box(section, LIST)).toMatchObject({ checked: true, locked: false })
  expect(box(section, 'Notas e pedidos').checked).toBe(false)
})
