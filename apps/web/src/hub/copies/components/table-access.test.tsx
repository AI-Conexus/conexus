import { TreatedTables } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, openData, treatedTable } from '../test-hub.tsx'

// A person who reads a table but not the treatments has no table page yet (#2271): no link leads there.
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
  openData(server, { granted, treated: granted }, path, role)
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

test.each([
  ['member', 0],
  ['owner', 1],
])(
  'a lista da Prata para %s: a linha fica, e só quem abre a tabela tem o link',
  async (role, links) => {
    open(role, `${LIST}/catalog?layer=silver&folder=sankhya`)
    const main = await page()
    expect(await main.findByText('Notas e pedidos')).toBeTruthy()
    expect(within(main.getByRole('table')).queryAllByRole('link')).toHaveLength(links)
    expect(main.queryAllByRole('link', { name: 'Ver tabela' })).toHaveLength(links)
  },
)

test.each([
  ['member', 0],
  ['owner', 1],
])('a árvore para %s: a tabela aparece, e só quem a abre tem o link', async (role, links) => {
  open(role, `${LIST}/catalog?layer=silver&folder=sankhya`)
  const nav = await frame()
  expect(await nav.findByTitle(`silver.${NAME}`)).toBeTruthy()
  expect(tableLinks().filter((link) => link.closest('nav') !== null)).toHaveLength(links)
})

test.each([
  ['member', 0],
  ['owner', 1],
])(
  'a busca da árvore para %s: a tabela é achada, e só quem a abre tem o link',
  async (role, links) => {
    open(role, `${LIST}/catalog`)
    const nav = await frame()
    await nav.findByRole('link', { name: /^Prata.*1$/ })
    fireEvent.change(nav.getByRole('searchbox', { name: 'Buscar nos dados' }), {
      target: { value: NAME },
    })
    expect(await nav.findByTitle(`silver.${NAME}`)).toBeTruthy()
    expect(tableLinks()).toHaveLength(links)
  },
)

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
