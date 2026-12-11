import type { CatalogTable } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'

// A route names its place when its module loads, so the language is English before the app is
// imported.
await i18n.changeLanguage('en')
const { hubServer } = await import('../../../platform/test-hub.tsx')
const { catalogTable, openExplorer, VENDA } = await import('../test-hub.tsx')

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

// The treated list, which also carries both names, is the owner's and the administrator's alone.
test.each(['owner', 'developer', 'member'])(
  'in English the %s lists, searches and titles each table by the name the catalog carries',
  async (role) => {
    openExplorer(server, { tables: [BRONZE, SILVER, VENDA], role })
    const list = within(await screen.findByRole('navigation', { name: 'Explorer' }))
    expect(textsOf(list.getAllByRole('link'))).toEqual([
      'Invoices and orders',
      'Clean invoices',
      // A person wrote this one: it has one name.
      VENDA.label,
    ])
    fireEvent.change(list.getByRole('searchbox'), { target: { value: 'clean inv' } })
    expect(textsOf(list.getAllByRole('link'))).toEqual(['Clean invoices'])
    fireEvent.click(list.getByRole('link', { name: 'Clean invoices' }))
    expect(await screen.findByRole('heading', { name: 'Clean invoices' })).toBeTruthy()
  },
)

test("in English on a phone the Explorer's top bar says Data", async () => {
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
  openExplorer(server, { tables: [BRONZE] })
  await screen.findByRole('navigation', { name: 'Explorer' })
  expect(within(screen.getByRole('banner')).getByText('Data', { exact: true })).toBeTruthy()
})

test('in Portuguese each table keeps the label of the catalog', async () => {
  await i18n.changeLanguage('pt-BR')
  const renamed: CatalogTable = {
    ...SILVER,
    localizedLabel: { 'pt-BR': 'Nome declarado depois', en: 'Clean invoices' },
  }
  openExplorer(server, { tables: [renamed], role: 'member' })
  expect(await screen.findByRole('link', { name: renamed.label })).toBeTruthy()
})
