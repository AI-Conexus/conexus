import { TreatedTables } from '@conexus/hub-api'
import { screen, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { lakeRun, lakeTable, openData, treatedTable } from '../test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}/data`
const BUILT = { status: 'BUILT', rows: 118402, at: '2026-11-02T13:02:14.000Z' }
const OTHER_ID = '33333333-3333-4333-8333-333333333333'
const ID_ONE = '44444444-4444-4444-8444-444444444444'

function open(held: Parameters<typeof openData>[1]) {
  return openData(server, held, HOME, 'owner')
}

function treatedOf(...tables: object[]) {
  return TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables })
}

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

function card(name: string) {
  return within(screen.getByRole('link', { name: new RegExp(`^${name}\\b`) }))
}

test('um sistema com várias tabelas caídas tem uma linha e um Religar só', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  open({
    tables: [lakeTable({ lastRun }), lakeTable({ id: OTHER_ID, name: 'sankhya__itens', lastRun })],
  })
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(await attention.findByRole('link', { name: 'Religar' })).toBeTruthy()
  expect(attention.getAllByRole('link', { name: 'Religar' })).toHaveLength(1)
  expect(attention.getByText('2 tabelas caíram com ele. Nada se perdeu.')).toBeTruthy()
  expect(attention.getByRole('link', { name: /^Matriz/ }).getAttribute('href')).toBe(
    `${HOME}/sources/matriz`,
  )
})

test('uma camada em parte diz quantas de quantas, e uma sem tabela diz Nenhuma tabela', async () => {
  open({
    tables: [lakeTable(), lakeTable({ id: OTHER_ID, name: 'sankhya__itens', lastRun: null })],
    treated: treatedOf(
      treatedTable('silver', ID_ONE, BUILT),
      treatedTable('silver', OTHER_ID, null),
    ),
  })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(card('Bronze').getByText('1 de 2 copiadas')).toBeTruthy()
  expect(card('Prata').getByText('1 de 2 tratadas')).toBeTruthy()
  expect(card('Ouro').getByText('Nenhuma tabela')).toBeTruthy()
})

test('o Religar que não dá para mostrar é dito, com tentar de novo', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  open({
    tables: [lakeTable({ lastRun })],
    answer: () => HttpResponse.json({}, { status: 500 }),
  })
  expect(
    await screen.findByText(/Não deu para ler as ligações, por isso o Religar não aparece/),
  ).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Religar' })).toBeNull()
})
