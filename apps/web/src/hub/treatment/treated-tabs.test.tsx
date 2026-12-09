// The tab of a treated table or a treatment lives in the address.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../platform/fixtures.ts'
import { hubServer } from '../../platform/test-hub.tsx'
import {
  bound,
  built,
  failed,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
  version,
} from './test-hub.tsx'

const server = hubServer()
const NOTAS = `${LIST}/treated/sankhya_notas`
const VENDA = `${LIST}/business/${MODEL_ID}`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

const FAILING = {
  path: VENDA,
  view: {
    list: listOf({ tables: [venda({ active: bound() })] }),
    models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
  },
}

test('a aba fica no endereço, e um endereço com a aba abre nela', async () => {
  const { history } = openTreatment(server, {
    path: `${NOTAS}?tab=columns`,
    view: { list: listOf({ tables: [notas()] }) },
  })
  const page = await main()
  expect((await page.findByRole('tab', { name: 'Colunas' })).getAttribute('aria-selected')).toBe(
    'true',
  )
  fireEvent.click(page.getByRole('tab', { name: 'Quem lê' }))
  await waitFor(() => expect(history.location.search).toBe('?tab=readBy'))
  expect(history.length).toBe(1)
  expect(page.getByRole('tab', { name: 'Quem lê' }).getAttribute('aria-selected')).toBe('true')
})

test('um endereço com uma aba que a página não tem abre na primeira', async () => {
  openTreatment(server, {
    path: `${NOTAS}?tab=versions`,
    view: { list: listOf({ tables: [notas()] }) },
  })
  const page = await main()
  expect(
    (await page.findByRole('tab', { name: 'Visão geral' })).getAttribute('aria-selected'),
  ).toBe('true')
})

test('o tratamento guarda a aba no endereço, e voltar do link de Quem lê reabre a mesma aba', async () => {
  const { history } = openTreatment(server, {
    path: NOTAS,
    view: {
      list: listOf({
        tables: [notas({ readBy: [{ layer: 'negocio', table: 'venda' }] }), venda()],
      }),
      models: { [MODEL_ID]: modelOf({ versions: [] }) },
    },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'Quem lê' }))
  fireEvent.click(await page.findByRole('link', { name: 'Negócio › venda' }))
  await waitFor(() => expect(history.location.pathname).toContain('/data/business/'))
  history.back()
  const back = await within(await screen.findByRole('main')).findByRole('tab', { name: 'Quem lê' })
  expect(back.getAttribute('aria-selected')).toBe('true')
})

test('a página do tratamento guarda a aba SQL no endereço', async () => {
  const { history } = openTreatment(server, {
    ...FAILING,
    path: VENDA,
  })
  fireEvent.click(await (await main()).findByRole('tab', { name: 'SQL' }))
  await waitFor(() => expect(history.location.search).toBe('?tab=sql'))
})
