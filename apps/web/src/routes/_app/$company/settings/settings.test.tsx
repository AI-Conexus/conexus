import { getCompany } from '@conexus/hub-api'
import { createMemoryHistory, createRoute } from '@tanstack/react-router'
import type { BoundFunctions, queries } from '@testing-library/react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ReceiptIcon } from 'lucide-react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../../../../main.tsx'
import { ANA, COMPANY } from '../../../../platform/fixtures.ts'
import { companyRead, hubServer, refusal, sessionRead } from '../../../../platform/test-hub.tsx'
import { mayOf } from '../../../../platform/test-may.ts'
import { Route as SettingsRoute } from './route.tsx'

const server = hubServer()
const ACCOUNT = `/${COMPANY.nickname}/settings/account`
// The router reads the tree when it is made, so a test adds a child for its own router and puts the
// real children back (`addChildren` replaces the list in place, in router-core 1.171).
const children = Object.values(SettingsRoute.children ?? {})

afterEach(() => {
  SettingsRoute.addChildren(children)
})

function open(path = ACCOUNT) {
  server.use(
    sessionRead(() => ANA),
    ...companyRead({ role: 'owner' }),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

type Nav = BoundFunctions<typeof queries>

/** Configurações' panel, beside the rail. */
async function index() {
  const nav = await screen.findByRole('navigation', { name: 'Navegação' })
  await within(nav).findByRole('searchbox', { name: 'Buscar nas configurações' })
  const panel = nav.querySelector<HTMLElement>('[data-sidebar="sidebar"]')
  if (panel === null) throw new Error('Configurações has no panel')
  return within(panel)
}

test('the Settings search has a short prompt and a specific accessible name', async () => {
  open()
  const nav = await index()
  const search = nav.getByRole('searchbox', { name: 'Buscar nas configurações' })
  expect(search.getAttribute('placeholder')).toBe('Buscar')
})

function linksOf(group: HTMLElement) {
  return within(group)
    .getAllByRole('link')
    .map((link) => link.textContent)
}

function groupOf(nav: Nav, name: string) {
  const group = nav.getByRole('heading', { name }).parentElement
  if (!group) throw new Error(`no group ${name}`)
  return group
}

/** The index's sections, without Integrações on its own line. */
function sections(nav: Nav) {
  return nav
    .queryAllByRole('link')
    .map((link) => link.textContent)
    .filter((text) => text !== 'Integrações')
}

test('Configurações no mesmo trilho: a busca, a empresa, Integrações na sua linha, depois Você, sem Voltar (critério 11)', async () => {
  open()
  const nav = await index()
  expect(nav.queryByRole('link', { name: 'Voltar' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Voltar' })).toBeNull()
  const order = nav.getAllByRole('link').map((link) => link.textContent)
  expect(order.indexOf('Geral')).toBe(0)
  expect(order.indexOf('Integrações')).toBe(order.indexOf('Internet') + 1)
  expect(order.indexOf('Minha conta')).toBe(order.indexOf('Integrações') + 1)
  expect(nav.getByRole('link', { name: 'Integrações' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations`,
  )
  expect(linksOf(groupOf(nav, 'Você'))).toEqual(['Minha conta', 'Contas de modelo', 'Meus padrões'])
  expect(linksOf(groupOf(nav, COMPANY.name))).toEqual([
    'Geral',
    'Pessoas e convites',
    'Grupos',
    'Acessos',
    'Registro de dados',
    'Padrões da empresa',
    'Memória observacional',
    'Internet',
  ])
  expect(sections(nav)).toHaveLength(11)
})

test('a busca acha pelo nome e pelas palavras, sem acento: "convite" leva a Pessoas e convites', async () => {
  open()
  const nav = await index()
  const search = nav.getByRole('searchbox', { name: 'Buscar nas configurações' })
  fireEvent.change(search, { target: { value: 'convite' } })
  expect(sections(nav)).toEqual(['Pessoas e convites'])
  fireEvent.change(search, { target: { value: 'CONTA' } })
  expect(sections(nav)).toEqual(['Minha conta', 'Contas de modelo'])
  fireEvent.change(search, { target: { value: 'e-mail' } })
  expect(sections(nav)).toEqual(['Minha conta'])
})

test('"raciocínio" e "modelo padrão" acham Meus padrões e Padrões da empresa, e Contas de modelo não guarda mais o modelo padrão', async () => {
  open()
  const nav = await index()
  const search = nav.getByRole('searchbox', { name: 'Buscar nas configurações' })
  for (const typed of ['raciocínio', 'raciocinio', 'modelo padrão']) {
    fireEvent.change(search, { target: { value: typed } })
    expect(sections(nav)).toEqual(['Padrões da empresa', 'Meus padrões'])
  }
})

test('a busca sem resultado diz "Nenhuma seção encontrada." e volta com o campo vazio', async () => {
  open()
  const nav = await index()
  const search = nav.getByRole('searchbox', { name: 'Buscar nas configurações' })
  fireEvent.change(search, { target: { value: 'xyzxyz' } })
  expect(nav.getByText('Nenhuma seção encontrada.')).toBeTruthy()
  expect(sections(nav)).toHaveLength(0)
  fireEvent.change(search, { target: { value: '' } })
  expect(nav.queryByText('Nenhuma seção encontrada.')).toBeNull()
  expect(sections(nav)).toHaveLength(11)
})

test('uma filha de settings com staticData.section aparece na sua ordem, sem mudar o índice', async () => {
  const extra = createRoute({
    getParentRoute: () => SettingsRoute,
    path: 'extra',
    staticData: {
      section: {
        group: 'company',
        label: 'Cobrança',
        icon: ReceiptIcon,
        summary: 'As faturas da empresa.',
        order: 15,
        keywords: ['fatura'],
      },
    },
    component: () => <p>Página de cobrança</p>,
  })
  SettingsRoute.addChildren([...children, extra])
  open()
  const nav = await index()
  expect(linksOf(groupOf(nav, COMPANY.name))).toEqual([
    'Geral',
    'Cobrança',
    'Pessoas e convites',
    'Grupos',
    'Acessos',
    'Registro de dados',
    'Padrões da empresa',
    'Memória observacional',
    'Internet',
  ])
  fireEvent.change(nav.getByRole('searchbox', { name: 'Buscar nas configurações' }), {
    target: { value: 'fatura' },
  })
  fireEvent.click(nav.getByRole('link', { name: 'Cobrança' }))
  expect(await screen.findByText('Página de cobrança')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Cobrança', level: 1 })).toBeTruthy()
})

test('no celular, Configurações abre no índice como lista, e uma seção abre com o seu título', async () => {
  const phone = vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: true,
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  try {
    const router = open(`/${COMPANY.nickname}/settings`)
    const main = within(await screen.findByRole('main'))
    expect(await main.findByRole('heading', { name: 'Configurações', level: 1 })).toBeTruthy()
    expect(router.state.location.pathname).toBe(`/${COMPANY.nickname}/settings`)
    fireEvent.click(main.getByRole('link', { name: 'Minha conta' }))
    expect(await main.findByRole('heading', { name: 'Minha conta', level: 1 })).toBeTruthy()
  } finally {
    phone.mockRestore()
  }
})

test('numa tela larga, Configurações abre Minha conta', async () => {
  const router = open(`/${COMPANY.nickname}/settings`)
  expect(await screen.findByRole('heading', { name: 'Minha conta', level: 1 })).toBeTruthy()
  expect(router.state.location.pathname).toBe(`/${COMPANY.nickname}/settings/account`)
})

test('um endereço de Configurações que não existe: só o não encontrado na área, sem o índice repetido nem outro título', async () => {
  open(`/${COMPANY.nickname}/settings/nao-existe`)
  const main = within(await screen.findByRole('main'))
  expect(
    await main.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect(main.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(main.queryByRole('searchbox', { name: 'Buscar nas configurações' })).toBeNull()
  expect(main.queryByRole('link', { name: 'Minha conta' })).toBeNull()
})

test('cada seção com o seu ícone: um svg dentro do link', async () => {
  open()
  const nav = await index()
  const links = nav.getAllByRole('link')
  expect(links).toHaveLength(12)
  for (const link of links) expect(link.querySelector('svg'), link.textContent ?? '').toBeTruthy()
})

test('o nome comprido da empresa numa linha: cortado com reticências e inteiro no title', async () => {
  const name = 'Empresa de Comércio e Serviços Padaria Central do Bairro Ltda'
  server.use(
    sessionRead(() => ANA),
    http.get(`*/api/companies/${COMPANY.id}`, () =>
      HttpResponse.json(
        getCompany.success.body.parse({
          company: { ...COMPANY, name },
          role: 'owner',
          mayInviteAs: [],
          may: mayOf('owner'),
        }),
      ),
    ),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [ACCOUNT] }))
  render(<Conexus conexus={conexus} />)
  const label = (await index()).getByRole('heading', { name })
  expect(label.title).toBe(name)
  expect(label.classList.contains('truncate')).toBe(true)
})

test('o título e a frase da seção: o título em text-display-narrow e a frase embaixo', async () => {
  open()
  const title = await screen.findByRole('heading', { name: 'Minha conta', level: 1 })
  expect(title.classList.contains('text-display-narrow')).toBe(true)
  const summary = title.nextElementSibling
  expect(summary?.tagName).toBe('P')
  expect(summary?.textContent?.length).toBeGreaterThan(0)
})

test('o menu da conta no pé do trilho em Configurações: Tema e Sair do Conexus', async () => {
  open()
  await index()
  const nav = within(screen.getByRole('navigation', { name: 'Navegação' }))
  fireEvent.click(await nav.findByRole('button', { name: 'Conta de Ana Lima' }))
  expect(await screen.findByRole('menuitemradio', { name: 'Escuro' })).toBeTruthy()
  expect(screen.getByRole('menuitem', { name: /Sair do Conexus/ })).toBeTruthy()
})

test('a falha de uma seção não leva o título', async () => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/members`, () => refusal('DATABASE_UNAVAILABLE')),
    sessionRead(() => ANA),
    ...companyRead({ role: 'owner' }),
  )
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/${COMPANY.nickname}/settings/people`] }),
  )
  render(<Conexus conexus={conexus} />)
  const main = within(await screen.findByRole('main'))
  expect(
    await main.findByRole('heading', { name: 'Não foi possível abrir esta página' }),
  ).toBeTruthy()
  expect(main.queryByRole('heading', { name: 'Pessoas e convites' })).toBeNull()
})

test('Aparência saiu: fora da barra, e o endereço antigo abre o não encontrado', async () => {
  open(`/${COMPANY.nickname}/settings/appearance`)
  const main = within(await screen.findByRole('main'))
  expect(
    await main.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect((await index()).queryByRole('link', { name: 'Aparência' })).toBeNull()
})

test('o membro vê só as seções que o Hub lhe permite, e um endereço direto abre a seção (critério 11)', async () => {
  server.use(
    sessionRead(() => ANA),
    ...companyRead({ role: 'member' }),
  )
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/${COMPANY.nickname}/settings/people`] }),
  )
  render(<Conexus conexus={conexus} />)
  const main = within(await screen.findByRole('main'))
  expect(await main.findByRole('heading', { name: 'Pessoas e convites', level: 1 })).toBeTruthy()
  const shown = sections(await index())
  expect(shown).toContain('Minha conta')
  expect(shown.length).toBeLessThan(11)
})
