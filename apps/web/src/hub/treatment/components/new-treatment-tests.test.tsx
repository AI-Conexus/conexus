import { fireEvent, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { Page } from '../test-form.tsx'
import { LIST, listOf, notas, openTreatment } from '../test-hub.tsx'
import { choose, openForm, save, type, withTests } from '../test-form.tsx'
import { match } from '../test-tests.ts'

// The Testes section of Novo tratamento and Propor mudança.
const server = hubServer()
const BUSINESS = `${LIST}/treatments`
const SQL = 'select nunota, tipmov\nfrom bronze.sankhya__notas'
const CONTROL = 'select sum(vlrnota) from bronze.sankhya__notas'

/** Clicks Acrescentar teste and gives the new test's part of the form. */
async function added(form: Page, number: number) {
  fireEvent.click(form.getByRole('button', { name: 'Acrescentar teste' }))
  return within(await form.findByRole('group', { name: `Teste ${number}` }))
}

function typed(form: Page) {
  type(form, 'Nome', 'venda')
  type(form, 'SQL', SQL)
}

test('sem teste, a seção diz Nenhum teste e oferece Acrescentar teste', async () => {
  openTreatment(server, { path: BUSINESS })
  const form = await openForm()

  const section = within(form.getByRole('group', { name: 'Testes' }))
  expect(section.getByText('Nenhum teste')).toBeTruthy()
  expect(section.getByRole('button', { name: 'Acrescentar teste' })).toBeTruthy()
})

test('Novo tratamento envia os testes acrescentados: um de valores aceitos e a Conferência', async () => {
  const { sent } = openTreatment(server, { path: BUSINESS })
  const form = await openForm()
  typed(form)

  const values = await added(form, 1)
  await choose(values, 'Tipo', 'valores aceitos')
  type(values, 'Coluna', 'tipmov')
  type(values, 'Valores aceitos', 'V, P')
  const check = await added(form, 2)
  await choose(check, 'Tipo', 'Conferência')
  await choose(check, 'Conferência', 'A soma de uma coluna bate com')
  type(check, 'Coluna', 'vlrnota')
  type(check, 'A soma de vlrnota bate com', CONTROL)
  expect(form.queryByText('Nenhum teste')).toBeNull()
  save(form)

  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({
    tests: [
      {
        id: 'teste_1',
        level: 'BLOCK',
        kind: 'ACCEPTED_VALUES',
        column: 'tipmov',
        values: ['V', 'P'],
      },
      {
        id: 'teste_2',
        level: 'BLOCK',
        kind: 'MATCH',
        measure: { kind: 'SUM', column: 'vlrnota' },
        control: CONTROL,
      },
    ],
  })
})

test('os testes não vazio, único e existe em, com o nível que avisa, vão como o contrato diz', async () => {
  const { sent } = openTreatment(server, {
    path: BUSINESS,
    view: {
      list: listOf({
        tables: [
          notas({ name: 'sankhya__parceiros', label: { 'pt-BR': 'Parceiros', en: 'Partners' } }),
        ],
      }),
    },
  })
  const form = await openForm()
  typed(form)

  type(await added(form, 1), 'Coluna', 'nunota')
  const one = await added(form, 2)
  await choose(one, 'Tipo', 'único')
  await choose(one, 'Nível', 'Avisa')
  type(one, 'Colunas', 'nunota, sequencia')
  const there = await added(form, 3)
  await choose(there, 'Tipo', 'existe em')
  type(there, 'Coluna', 'codparc')
  await choose(there, 'Tabela', 'Parceiros')
  type(there, 'Coluna na tabela', 'codparc')
  save(form)

  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({
    tests: [
      { id: 'teste_1', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' },
      { id: 'teste_2', level: 'WARN', kind: 'UNIQUE', columns: ['nunota', 'sequencia'] },
      {
        id: 'teste_3',
        level: 'BLOCK',
        kind: 'RELATIONSHIP',
        column: 'codparc',
        to: { layer: 'silver', table: 'sankhya__parceiros', column: 'codparc' },
      },
    ],
  })
})

test('Propor mudança abre com os testes da versão ativa, e envia o que foi mudado e sem o removido', async () => {
  const { sent } = openTreatment(server, withTests())
  const form = await openForm('Propor mudança')
  const first = within(form.getByRole('group', { name: 'Teste 1' }))
  expect(first.getByRole('textbox', { name: 'Coluna' })).toHaveProperty('value', 'nunota')
  const second = within(form.getByRole('group', { name: 'Teste 2' }))
  expect(second.getByRole('textbox', { name: 'Valores aceitos' })).toHaveProperty('value', 'V, P')

  type(second, 'Valores aceitos', 'V, P, D')
  fireEvent.click(form.getByRole('button', { name: 'Remover teste 1' }))
  const third = await added(form, 2)
  type(third, 'Coluna', 'codparc')
  save(form)

  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({
    tests: [
      { id: 'teste_2', kind: 'ACCEPTED_VALUES', values: ['V', 'P', 'D'] },
      // The smallest name no test of the form holds.
      { id: 'teste_1', kind: 'NOT_NULL', column: 'codparc' },
    ],
  })
})

test('Propor mudança sem mexer nos testes envia os mesmos, a Conferência inclusive', async () => {
  const tests = [match({ kind: 'COUNT' }, 'teste_1')]
  const { sent } = openTreatment(server, withTests(tests))
  save(await openForm('Propor mudança'))

  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ tests })
})
