import { within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { Page } from '../test-form.tsx'
import { openTreatment, refused } from '../test-hub.tsx'
import { choose, openForm, save, type, withTests } from '../test-form.tsx'
import { accepted, exists, match, notNull } from '../test-tests.ts'

// Each refusal of a proposal's test, on that test and with its reason.
const server = hubServer()

const COLUMN = 'Confira o teste 2: o nome da coluna não é válido.'
const NAME = 'Confira o teste 2: outro teste já usa este nome.'
const READS = 'Confira o teste 2: a conferência só pode ler tabelas do Bronze.'
const QUERY = 'Confira o teste 2: a conferência precisa ser uma única consulta SELECT.'
const GENERIC = 'Confira o teste 2: o que ele diz não é aceito.'
const TOO_MANY = 'Uma tabela pode ter até 30 testes.'

/** The alert of the second test, and none on the first. */
async function onTheSecond(form: Page, said: string) {
  const second = within(await form.findByRole('group', { name: 'Teste 2' }))
  expect((await second.findByRole('alert')).textContent).toBe(said)
  expect(within(form.getByRole('group', { name: 'Teste 1' })).queryByRole('alert')).toBeNull()
  expect(form.getByRole('textbox', { name: 'SQL' }).getAttribute('aria-invalid')).toBeNull()
}

const INVALID = 'TREATMENT_TEST_INVALID'
const MALFORMED = 'REQUEST_MALFORMED'

test.each([
  ['um id repetido', INVALID, '/tests/1/id', NAME],
  ['um controle fora do Bronze', INVALID, '/tests/1/control', READS],
  ['uma coluna fora do padrão', MALFORMED, '/tests/1/column', COLUMN],
  ['uma das colunas do Único fora do padrão', MALFORMED, '/tests/1/columns/0', COLUMN],
  ['a lista de colunas do Único', MALFORMED, '/tests/1/columns', COLUMN],
  ['a coluna na outra tabela', MALFORMED, '/tests/1/to/column', COLUMN],
  ['a coluna somada', MALFORMED, '/tests/1/measure/column', COLUMN],
  ['um controle com {{', MALFORMED, '/tests/1/control', QUERY],
  ['um __ no id', MALFORMED, '/tests/1/id', GENERIC],
  ['um valor aceito', MALFORMED, '/tests/1/values/0', GENERIC],
  ['a outra tabela', MALFORMED, '/tests/1/to/table', GENERIC],
  ['o teste inteiro', MALFORMED, '/tests/1', GENERIC],
] as const)('a recusa de %s aparece no teste 2 com o motivo', async (_, code, path, said) => {
  const extra = code === INVALID ? { test: 1, path } : { path }
  openTreatment(server, { ...withTests(), answers: { version: () => refused(code, extra) } })
  const form = await openForm('Propor mudança')

  save(form)

  await onTheSecond(form, said)
})

test('a recusa de mais de 30 testes diz o limite acima do botão, sem número de teste', async () => {
  openTreatment(server, {
    ...withTests(),
    answers: { version: () => refused('REQUEST_MALFORMED', { path: '/tests' }) },
  })
  const form = await openForm('Propor mudança')

  save(form)

  expect((await form.findByRole('alert')).textContent).toBe(TOO_MANY)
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

test.each([
  ['uma coluna', notNull('nunota', 'teste_2'), 'Coluna', 'Tipo Mov', COLUMN],
  [
    'uma coluna na outra tabela',
    exists('codparc', 'silver', 'sankhya__parceiros', 'teste_2'),
    'Coluna na tabela',
    'Cod Parc',
    COLUMN,
  ],
  [
    'a coluna somada',
    match({ kind: 'SUM', column: 'vlrnota' }, 'teste_2'),
    'Coluna',
    'Vlr Nota',
    COLUMN,
  ],
  [
    'uma lista sem valores aceitos',
    accepted('tipmov', ['V'], 'teste_2'),
    'Valores aceitos',
    '',
    GENERIC,
  ],
] as const)(
  '%s que o contrato não aceita é recusada no teste, sem pedir nada ao Hub',
  async (_, second, label, value, said) => {
    const { sent } = openTreatment(server, withTests([notNull('nunota'), second]))
    const form = await openForm('Propor mudança')

    type(within(form.getByRole('group', { name: 'Teste 2' })), label, value)
    save(form)

    await onTheSecond(form, said)
    expect(sent).toEqual([])
  },
)

test('uma das colunas do Único que o contrato não aceita é recusada no teste', async () => {
  const { sent } = openTreatment(server, withTests())
  const form = await openForm('Propor mudança')
  const second = within(form.getByRole('group', { name: 'Teste 2' }))

  await choose(second, 'Tipo', 'único')
  type(second, 'Colunas', 'nunota, Tipo Mov')
  save(form)

  await onTheSecond(form, COLUMN)
  expect(sent).toEqual([])
})

test('um controle com {{ é recusado no campo dele, sem pedir nada ao Hub', async () => {
  const { sent } = openTreatment(
    server,
    withTests([notNull('nunota'), match({ kind: 'COUNT' }, 'teste_2')]),
  )
  const form = await openForm('Propor mudança')

  type(form, 'A contagem bate com', 'select {{ 1 }}')
  save(form)

  await onTheSecond(form, QUERY)
  const control = form.getByRole('textbox', { name: 'A contagem bate com' })
  expect(document.getElementById(control.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    QUERY,
  )
  expect(sent).toEqual([])
})

test('mais de 30 testes no formulário dizem o limite, sem pedir nada ao Hub', async () => {
  const many = Array.from({ length: 31 }, (_, at) => notNull('nunota', `teste_${at + 1}`))
  const { sent } = openTreatment(server, withTests(many))
  const form = await openForm('Propor mudança')

  save(form)

  expect((await form.findByRole('alert')).textContent).toBe(TOO_MANY)
  expect(sent).toEqual([])
})

test('uma relação com uma tabela que a empresa não tem aparece no teste dela, com a tabela', async () => {
  openTreatment(server, {
    ...withTests([notNull('nunota'), exists('codparc', 'silver', 'sankhya__parceiros', 'teste_2')]),
    answers: {
      version: () => refused('TREATMENT_INPUT_UNKNOWN', { table: 'silver.sankhya__parceiros' }),
    },
  })
  const form = await openForm('Propor mudança')

  save(form)

  await onTheSecond(
    form,
    'A empresa não tem uma das tabelas que o SQL lê. Tabela: silver.sankhya__parceiros.',
  )
})

test.each([
  [
    'TREATMENT_SQL_INVALID',
    { position: { line: 2, column: 7 } },
    'O SQL tem um erro de escrita. Linha 2, coluna 7.',
  ],
  ['TREATMENT_SQL_NOT_A_QUERY', {}, QUERY],
  ['TREATMENT_SQL_TEMPLATE', {}, QUERY],
  [
    'TREATMENT_INPUT_UNQUALIFIED',
    { table: 'sankhya__notas' },
    'Escreva cada tabela com a camada na frente: bronze, silver ou gold. Tabela: sankhya__notas.',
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
