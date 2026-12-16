// The tab of a treated table or a treatment lives in the address.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
} from '../test-hub.tsx'

const server = hubServer()
const NOTAS = `${LIST}/silver/sankhya__notas`
const VENDA = `${LIST}/gold/venda`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

const _FAILING = {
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
  expect((await page.findByRole('tab', { name: /Colunas/ })).getAttribute('aria-selected')).toBe(
    'true',
  )
  fireEvent.click(page.getByRole('tab', { name: 'Linhagem' }))
  await waitFor(() => expect(history.location.search).toBe('?tab=lineage'))
  expect(history.length).toBe(1)
  expect(page.getByRole('tab', { name: 'Linhagem' }).getAttribute('aria-selected')).toBe('true')
})

test('um endereço com uma aba que a página não tem abre na primeira', async () => {
  openTreatment(server, {
    path: `${NOTAS}?tab=versions`,
    view: { list: listOf({ tables: [notas()] }) },
  })
  const page = await main()
  expect((await page.findByRole('tab', { name: 'Linhas' })).getAttribute('aria-selected')).toBe(
    'true',
  )
})

test('a tabela guarda a aba no endereço, e voltar do link de Lida por reabre a mesma aba', async () => {
  const { history } = openTreatment(server, {
    path: NOTAS,
    view: {
      list: listOf({
        tables: [notas({ readBy: [{ layer: 'gold', table: 'venda' }] }), venda()],
      }),
      models: { [MODEL_ID]: modelOf({ versions: [] }) },
    },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'Linhagem' }))
  fireEvent.click(await page.findByRole('link', { name: 'Ouro › venda' }))
  await waitFor(() => expect(history.location.pathname).toContain('/data/gold/'))
  history.back()
  const back = await within(await screen.findByRole('main')).findByRole('tab', { name: 'Linhagem' })
  expect(back.getAttribute('aria-selected')).toBe('true')
})
