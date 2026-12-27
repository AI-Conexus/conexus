import { DataRun, TreatedTables } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { dayOfRuns, treated } from '../../runs/test-runs.ts'
import { LIST, openData, treatedTable } from '../test-hub.tsx'

// A person who reads a table but not the treatments opens its page as anyone else does (#2271).
const server = hubServer()
afterEach(() => vi.restoreAllMocks())

const SILVER_ID = '44444444-4444-4444-8444-444444444444'
const FAILED = { status: 'FAILED', failure: 'x', line: null, at: '2026-11-02T13:05:00.000Z' }
const NAME = 'sankhya__t4'
const granted = TreatedTables.parse({
  lake: 'CURRENT',
  lastRun: null,
  tables: [treatedTable('silver', SILVER_ID, FAILED)],
})
const TABLE_HREF = `/${COMPANY.nickname}/data/silver/${NAME}`

function open(role: string, path: string) {
  return openData(server, { granted, treated: granted }, path, role)
}

function tableLinks() {
  return screen.queryAllByRole('link').filter((link) => link.getAttribute('href') === TABLE_HREF)
}

async function frame() {
  return within(await screen.findByRole('navigation', { name: 'Dados' }))
}

/** The main of Dados, once the frame with its tree is up and the opening screen is gone. */
async function page() {
  await frame()
  return within(screen.getByRole('main'))
}

/** The member ends on the table's own page, not on the page of a table that is not there. */
async function onTablePage(history: ReturnType<typeof openData>) {
  await waitFor(() => expect(history.location.pathname).toBe(TABLE_HREF))
  const main = await page()
  expect(await main.findByRole('heading', { name: `silver.${NAME}`, level: 1 })).toBeTruthy()
  expect(main.getByRole('tablist')).toBeTruthy()
}

test.each(['Notas e pedidos', 'Ver tabela'])(
  'um membro com concessão segue "%s", na lista da Prata, até a página da tabela',
  async (link) => {
    const history = open('member', `${LIST}/catalog?layer=silver&folder=sankhya`)
    const main = await page()
    fireEvent.click(await main.findByRole('link', { name: new RegExp(link) }))
    await onTablePage(history)
  },
)

test('um membro com concessão segue a árvore até a página da tabela', async () => {
  const history = open('member', `${LIST}/catalog?layer=silver&folder=sankhya`)
  const nav = await frame()
  fireEvent.click(await nav.findByTitle(`silver.${NAME}`))
  await onTablePage(history)
})

test('um membro com concessão segue a busca da árvore até a página da tabela', async () => {
  const history = open('member', `${LIST}/catalog`)
  const nav = await frame()
  await nav.findByRole('link', { name: /^Prata.*1$/ })
  fireEvent.change(nav.getByRole('searchbox', { name: 'Buscar nos dados' }), {
    target: { value: NAME },
  })
  await waitFor(() => expect(tableLinks()).toHaveLength(1))
  fireEvent.click(await nav.findByTitle(`silver.${NAME}`))
  await onTablePage(history)
})

test('um membro com concessão segue "Abrir o tratamento", nas Execuções, até a página da tabela', async () => {
  const built = treated()
  if (built.kind !== 'treatment') throw new Error('a treatment run')
  const run = DataRun.parse({
    ...built,
    models: built.models.map((model) => ({ ...model, layer: 'silver', name: NAME })),
  })
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json(dayOfRuns([run]))),
  )
  const history = open('member', `${LIST}/runs`)
  const main = await page()
  fireEvent.click(await main.findByRole('link', { name: 'Abrir o tratamento' }))
  await onTablePage(history)
})

test('quem não propõe tratamento não vê Mover na lista da Prata', async () => {
  open('member', `${LIST}/catalog?layer=silver&folder=sankhya`)
  const main = await page()
  await main.findByText('Notas e pedidos')
  expect(main.queryByRole('button', { name: /^Mais ações/ })).toBeNull()
})

test.each([
  ['da camada', `${LIST}/catalog?layer=silver`],
  ['de uma pasta', `${LIST}/catalog?layer=silver&folder=sankhya`],
])('no telefone, a página %s tem Ver a árvore do catálogo', async (_, path) => {
  // A 390 px wide screen, as `matchMedia` answers it: jsdom lays nothing out.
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
  open('owner', path)
  expect(await screen.findByRole('button', { name: 'Ver a árvore do catálogo' })).toBeTruthy()
})
