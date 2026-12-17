import type { CatalogTable } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'

// A route names its place when its module loads, so the language is English before the app is
// imported.
await i18n.changeLanguage('en')
const { hubServer } = await import('../../../platform/test-hub.tsx')
const { catalogTable, openQueries, VENDA } = await import('../test-hub.tsx')

const server = hubServer()

beforeEach(async () => {
  await i18n.changeLanguage('en')
})
afterEach(() => {
  vi.restoreAllMocks()
})

const BRONZE: CatalogTable = {
  ...catalogTable('bronze', 'sankhya__notas', 'Notas e pedidos'),
  localizedLabel: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
}
const SILVER: CatalogTable = {
  ...catalogTable('silver', 'sankhya__notas', 'Notas e pedidos tratadas'),
  localizedLabel: { 'pt-BR': 'Notas e pedidos tratadas', en: 'Clean invoices' },
}

function textsOf(elements: HTMLElement[]) {
  return elements.map((one) => one.textContent)
}

function titlesOf(elements: HTMLElement[]) {
  return elements.map((one) => one.getAttribute('title'))
}

async function tables() {
  const side = within(await screen.findByRole('navigation', { name: 'Queries and tables' }))
  fireEvent.click(side.getByRole('tab', { name: 'Tables' }))
  return side
}

test.each(['owner', 'developer', 'member'])(
  'in English the %s lists and searches each table by the name the catalog carries',
  async (role) => {
    openQueries(server, { tables: [BRONZE, SILVER, VENDA], role })
    const side = await tables()
    expect(titlesOf(await side.findAllByRole('button', { name: /^Write/ }))).toEqual([
      'Invoices and orders',
      'Clean invoices',
      // A person wrote this one: it has one name.
      VENDA.label,
    ])
    fireEvent.change(side.getByRole('searchbox'), { target: { value: 'clean inv' } })
    expect(titlesOf(side.getAllByRole('button', { name: /^Write/ }))).toEqual(['Clean invoices'])
  },
)

test("in English on a phone the page's top bar names the place", async () => {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: 390 <= Number(/max-width: (\d+)px/.exec(media)?.[1] ?? Number.NEGATIVE_INFINITY),
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  openQueries(server, { tables: [BRONZE] })
  expect(await screen.findByRole('heading', { name: 'New query', level: 1 })).toBeTruthy()
  expect(within(screen.getByRole('banner')).getByText('Queries', { exact: true })).toBeTruthy()
})

test('in English the page runs with its own words', async () => {
  openQueries(server)
  fireEvent.change(await screen.findByRole('textbox', { name: 'Query' }), {
    target: { value: 'select 1' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Run · 200 rows' }))
  expect(await screen.findByRole('grid', { name: 'Result' })).toBeTruthy()
  expect(screen.getByText(/^Data from .+ ago/)).toBeTruthy()
})

test('in Portuguese each table keeps the label of the catalog', async () => {
  await i18n.changeLanguage('pt-BR')
  const renamed: CatalogTable = {
    ...SILVER,
    localizedLabel: { 'pt-BR': 'Nome declarado depois', en: 'Clean invoices' },
  }
  openQueries(server, { tables: [renamed], role: 'member' })
  const side = within(await screen.findByRole('navigation', { name: 'Consultas e tabelas' }))
  fireEvent.click(side.getByRole('tab', { name: 'Tabelas' }))
  expect(titlesOf(await side.findAllByRole('button', { name: /^Escrever/ }))).toEqual([
    renamed.label,
  ])
})
