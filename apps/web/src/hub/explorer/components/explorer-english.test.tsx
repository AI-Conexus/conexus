import { listTreatedTables } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { i18n } from '../../../platform/i18n.ts'

// A route names its place when its module loads, so the language is English before the app is
// imported.
await i18n.changeLanguage('en')
const { hubServer } = await import('../../../platform/test-hub.tsx')
const { catalogTable, openExplorer, VENDA } = await import('../test-hub.tsx')
const { lakeTable } = await import('../../copies/test-hub.tsx')
const { listOf, notas } = await import('../../treatment/test-hub.tsx')

const server = hubServer()

beforeEach(async () => {
  await i18n.changeLanguage('en')
})
afterEach(() => vi.restoreAllMocks())

const BRONZE = catalogTable('bronze', 'sankhya__notas', 'Notas e pedidos')
const SILVER = catalogTable('silver', 'sankhya__notas', 'Notas e pedidos tratadas')

/** The lists that carry what each connector declares in both languages. */
function declaredNames() {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([lakeTable()])),
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json(
        listTreatedTables.success.body.parse(
          listOf({
            tables: [
              notas({ label: { 'pt-BR': 'Notas e pedidos tratadas', en: 'Clean invoices' } }),
            ],
          }),
        ),
      ),
    ),
  )
}

function open() {
  openExplorer(server, { tables: [BRONZE, SILVER, VENDA] })
  declaredNames()
}

test('in English the Explorer lists, searches and titles each table by the name its connector declares', async () => {
  open()
  const list = within(await screen.findByRole('navigation', { name: 'Explorer' }))
  expect(list.getAllByRole('link').map((one) => one.textContent)).toEqual([
    'Invoices and orders',
    'Clean invoices',
    // A person wrote this one: it has one name.
    VENDA.label,
  ])
  fireEvent.change(list.getByRole('searchbox'), { target: { value: 'invoices and' } })
  expect(list.getAllByRole('link').map((one) => one.textContent)).toEqual(['Invoices and orders'])
  fireEvent.click(list.getByRole('link', { name: 'Invoices and orders' }))
  expect(await screen.findByRole('heading', { name: 'Invoices and orders' })).toBeTruthy()
})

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
  open()
  await screen.findByRole('navigation', { name: 'Explorer' })
  expect(within(screen.getByRole('banner')).getByText('Data', { exact: true })).toBeTruthy()
})
