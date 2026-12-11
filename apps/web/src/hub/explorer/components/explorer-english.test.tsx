import { listTreatedTables } from '@conexus/hub-api'
import { focusManager } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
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
afterEach(() => {
  vi.restoreAllMocks()
  focusManager.setFocused(undefined)
})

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

/** Every request for `path` the Hub receives from here on. */
function requestsTo(...paths: string[]) {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url)
    if (paths.some((path) => pathname.endsWith(path))) seen.push(pathname)
  })
  return seen
}

test.each([
  { role: 'developer', status: 404, code: 'NOT_FOUND' },
  { role: 'owner', status: 503, code: 'UNAVAILABLE' },
])(
  'in English a $role whose treated list answers $code keeps the typed query after leaving the tab and coming back',
  async ({ role, status, code }) => {
    openExplorer(server, { tables: [BRONZE], role })
    let refused = 0
    let held: Promise<void> | undefined
    server.use(
      http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([lakeTable()])),
      http.get(`*/api/companies/${COMPANY.id}/data/treated`, async () => {
        refused += 1
        await held
        return HttpResponse.json({ code }, { status })
      }),
    )
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Query' })
    fireEvent.change(field, { target: { value: 'select 42' } })
    const before = refused
    // The reply to a second ask stays in the air while the screen is looked at.
    const second = Promise.withResolvers<void>()
    held = second.promise
    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
    // The role that may not ask never does; the other one asks again.
    if (role === 'owner') expect(refused).toBeGreaterThan(before)
    expect(screen.getByRole('textbox', { name: 'Query' })).toBe(field)
    expect(field.value).toBe('select 42')
    if (role === 'developer') expect(refused).toBe(0)
    second.resolve()
  },
)

test('in English no Portuguese name shows before the declared names arrive', async () => {
  openExplorer(server, { tables: [BRONZE] })
  declaredNames()
  const held = Promise.withResolvers<void>()
  let asked = false
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, async () => {
      asked = true
      await held.promise
      return HttpResponse.json([lakeTable()])
    }),
  )
  await waitFor(() => expect(asked).toBe(true))
  // Long enough for the catalog to have been drawn, had nothing held it.
  await expect(screen.findByText(BRONZE.label, {}, { timeout: 300 })).rejects.toThrow()
  held.resolve()
  expect(await screen.findByRole('link', { name: 'Invoices and orders' })).toBeTruthy()
})

test('in Portuguese the Explorer makes no read for the names', async () => {
  await i18n.changeLanguage('pt-BR')
  const reads = requestsTo('/lake-tables', '/data/treated')
  openExplorer(server, { tables: [BRONZE] })
  declaredNames()
  expect(await screen.findByRole('link', { name: BRONZE.label })).toBeTruthy()
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(reads).toEqual([])
})
