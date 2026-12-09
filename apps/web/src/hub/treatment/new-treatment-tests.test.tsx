import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../platform/test-hub.tsx'
import { pickOption } from '../../platform/test-hub-access.tsx'
import {
  bound,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  refused,
  venda,
} from './test-hub.tsx'
import { accepted, exists, match, notNull } from './test-tests.ts'

// The Testes section of Novo tratamento and Propor mudança, and each refusal on its test.
const server = hubServer()
const BUSINESS = `${LIST}?layer=business`
const SQL = 'select nunota, tipmov\nfrom current.sankhya_notas'
const CONTROL = 'select sum(vlrnota) from current.sankhya_notas'

type Page = ReturnType<typeof within>

async function openForm(label = 'Novo tratamento') {
  fireEvent.click(await screen.findByRole('button', { name: label }))
  return within(await screen.findByRole('dialog', { name: label }))
}

function type(page: Page, label: string, value: string) {
  fireEvent.change(page.getByRole('textbox', { name: label }), { target: { value } })
}

async function choose(page: Page, label: string, option: string) {
  await pickOption(label, option, page)
  await waitFor(() => expect(page.getByLabelText(label).textContent).toContain(option))
}

/** Clicks Acrescentar teste and gives the new test's part of the form. */
async function added(form: Page, number: number) {
  fireEvent.click(form.getByRole('button', { name: 'Acrescentar teste' }))
  return within(await form.findByRole('group', { name: `Teste ${number}` }))
}

function typed(form: Page) {
  type(form, 'Nome', 'venda')
  type(form, 'SQL', SQL)
}

function save(form: Page) {
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
}

function withTests(tests = [notNull('nunota'), accepted('tipmov', ['V', 'P'], 'teste_2')]) {
  const active = bound({ tests })
  return {
    path: `${LIST}/business/${MODEL_ID}`,
    view: {
      list: listOf({ tables: [venda({ active })] }),
      models: { [MODEL_ID]: modelOf({ versions: [active] }) },
    },
  }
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
    view: { list: listOf({ tables: [notas({ name: 'sankhya_parceiros', label: 'Parceiros' })] }) },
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
        to: { layer: 'tratado', table: 'sankhya_parceiros', column: 'codparc' },
      },
    ],
  })
})

test('Propor mudança abre com os testes da versão ligada, e envia o que foi mudado e sem o removido', async () => {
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

const SAID = 'Confira o teste 2: o que ele diz não é aceito.'

/** The alert of the second test, and none on the first. */
async function onTheSecond(form: Page, said: string) {
  const second = within(await form.findByRole('group', { name: 'Teste 2' }))
  expect((await second.findByRole('alert')).textContent).toBe(said)
  expect(within(form.getByRole('group', { name: 'Teste 1' })).queryByRole('alert')).toBeNull()
  expect(form.getByRole('textbox', { name: 'SQL' }).getAttribute('aria-invalid')).toBeNull()
}

test.each([
  ['um id repetido ou um controle fora de current', 'TREATMENT_TEST_INVALID', { test: 1 }],
  ['uma coluna fora do padrão', 'REQUEST_MALFORMED', { path: '/tests/1/column' }],
  ['um __ no id', 'REQUEST_MALFORMED', { path: '/tests/1/id' }],
] as const)('a recusa de %s aparece no teste 2', async (_, code, extra) => {
  openTreatment(server, { ...withTests(), answers: { version: () => refused(code, extra) } })
  const form = await openForm('Propor mudança')

  save(form)

  await onTheSecond(form, SAID)
})

test('a recusa de mais de 30 testes aponta o teste 31, acima do botão', async () => {
  openTreatment(server, {
    ...withTests(),
    answers: { version: () => refused('REQUEST_MALFORMED', { path: '/tests' }) },
  })
  const form = await openForm('Propor mudança')

  save(form)

  expect((await form.findByRole('alert')).textContent).toBe(
    'Confira o teste 31: o que ele diz não é aceito.',
  )
})

test('um pedido recusado fora dos testes fica acima do botão, com a frase de sempre', async () => {
  openTreatment(server, {
    ...withTests(),
    answers: { version: () => refused('REQUEST_MALFORMED', { path: '/description' }) },
  })
  const form = await openForm('Propor mudança')

  save(form)

  expect((await form.findByRole('alert')).textContent).toBe(
    'O Conexus não entendeu o pedido. Recarregue a página e tente de novo.',
  )
})

test('uma coluna que o contrato não aceita é recusada no teste, sem pedir nada ao Hub', async () => {
  const { sent } = openTreatment(server, withTests())
  const form = await openForm('Propor mudança')

  type(within(form.getByRole('group', { name: 'Teste 2' })), 'Coluna', 'Tipo Mov')
  save(form)

  await onTheSecond(form, SAID)
  expect(sent).toEqual([])
})

test('uma relação com uma tabela que a empresa não tem aparece no teste dela, com a tabela', async () => {
  openTreatment(server, {
    ...withTests([notNull('nunota'), exists('codparc', 'tratado', 'sankhya_parceiros', 'teste_2')]),
    answers: {
      version: () => refused('TREATMENT_INPUT_UNKNOWN', { table: 'tratado.sankhya_parceiros' }),
    },
  })
  const form = await openForm('Propor mudança')

  save(form)

  await onTheSecond(
    form,
    'A empresa não tem uma das tabelas que o SQL lê. Tabela: tratado.sankhya_parceiros.',
  )
})

test.each([
  [
    'TREATMENT_SQL_INVALID',
    { position: { line: 2, column: 7 } },
    'O SQL tem um erro de escrita. Linha 2, coluna 7.',
  ],
  ['TREATMENT_SQL_NOT_A_QUERY', {}, 'Escreva um só comando, que comece com SELECT ou WITH.'],
  [
    'TREATMENT_INPUT_UNQUALIFIED',
    { table: 'sankhya_notas' },
    'Escreva cada tabela com a área na frente: current, tratado ou negocio. Tabela: sankhya_notas.',
  ],
] as const)('a recusa %s do controle aparece no campo dele', async (code, extra, said) => {
  openTreatment(server, {
    ...withTests([notNull('nunota'), match({ kind: 'COUNT' }, 'teste_2')]),
    answers: { version: () => refused(code, { ...extra, test: 1 }) },
  })
  const form = await openForm('Propor mudança')

  save(form)

  await onTheSecond(form, said)
  const control = form.getByRole('textbox', { name: 'A contagem bate com' })
  expect(control.getAttribute('aria-invalid')).toBe('true')
  expect(document.getElementById(control.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    said,
  )
})
