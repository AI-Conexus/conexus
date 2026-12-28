import { CompanyRecord, listCompanies, registerClient } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { sentenceOfCode } from '../../../lib/hub.ts'
import {
  ACTIVE_COMPANY,
  awaitingCompany,
  centralHub,
  companyRead,
  DELETING_COMPANY,
  hubServer,
  pageMain,
  refusal,
} from '../../../lib/test-hub.tsx'
import { Conexus, createConexus } from '../../../main.tsx'

// The Central on the d2 shell (#2045, U3): its rail, and the companies' panel on Clientes.
const server = hubServer()
const NEW = '/operations/clients/new'

function open(path: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

/** The page beside the sidebar, where a page's own texts are read. */
async function sheet() {
  return within(await pageMain())
}

/** The Central's sidebar: the rail, and the panel beside it when the place has one. */
async function centralSidebar() {
  const nav = await screen.findByRole('navigation', { name: 'Navegação' })
  const rail = nav.querySelector<HTMLElement>('[data-slot="sidebar-rail-column"]')
  if (rail === null) throw new Error('the Central has no rail')
  const panel = nav.querySelector<HTMLElement>('[data-sidebar="sidebar"]')
  return { nav: within(nav), rail: within(rail), panel: panel === null ? null : within(panel) }
}

/** The Central's panel, once it is drawn. */
async function companiesPanel() {
  const { panel } = await centralSidebar()
  if (panel === null) throw new Error('the place has no panel')
  return panel
}

function companiesNamed(...names: string[]): CompanyRecord[] {
  return names.map((name, index) =>
    CompanyRecord.parse({ ...ACTIVE_COMPANY, name, companyId: String(index + 1).repeat(32) }),
  )
}

test('a Central no trilho: a marca leva a /, a placa da Central, Clientes atual e Estado do Conexus; no pé só a conta (critério 13)', async () => {
  server.use(...centralHub([]))
  open('/operations/clients')
  const { rail } = await centralSidebar()
  expect(rail.getByRole('link', { name: 'Conexus, ir ao Início' }).getAttribute('href')).toBe('/')
  expect(rail.getByText('Central')).toBeTruthy()
  expect(rail.queryByRole('button', { name: /Ir para uma empresa/ })).toBeNull()
  expect(rail.getByRole('link', { name: 'Clientes' }).getAttribute('aria-current')).toBe('page')
  expect(rail.getByRole('link', { name: 'Estado do Conexus' }).getAttribute('href')).toBe(
    '/operations/status',
  )
  expect(rail.getByRole('button', { name: 'Conta de Ana Lima' })).toBeTruthy()
  expect(rail.queryAllByLabelText(/^(Avisos|Notificações|Configurações)/)).toEqual([])
})

test('o painel da Central lista os clientes com o estado, e "Ver todos os clientes" quando há mais (critério 13)', async () => {
  server.use(
    http.get('*/api/clients', () =>
      HttpResponse.json({
        clients: companiesNamed('Padaria Silva', 'Mercado Sol', 'Oficina Lua'),
        total: 3,
        next: { kind: 'MORE', page: 'p2' },
      }),
    ),
    ...centralHub([]),
  )
  open(NEW)
  const panel = await companiesPanel()
  for (const name of ['Padaria Silva', 'Mercado Sol', 'Oficina Lua']) {
    expect(await panel.findByRole('link', { name: `${name}, Ativo` })).toBeTruthy()
  }
  expect(panel.getByRole('link', { name: 'Ver todos os clientes' }).getAttribute('href')).toBe(
    '/operations/clients',
  )
  const register = panel.getByRole('link', { name: 'Cadastrar cliente' })
  const first = panel.getByRole('link', { name: 'Padaria Silva, Ativo' })
  expect(register.getAttribute('href')).toBe(NEW)
  expect(register.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('cada cliente do painel leva o ponto do seu estado: verde ativo, laranja aguardando o dono, vermelho apagando', async () => {
  server.use(
    ...centralHub([
      CompanyRecord.parse({ ...ACTIVE_COMPANY, name: 'Padaria Silva', companyId: '1'.repeat(32) }),
      CompanyRecord.parse({ ...awaitingCompany(), name: 'Mercado Sol', companyId: '2'.repeat(32) }),
      CompanyRecord.parse({ ...DELETING_COMPANY, name: 'Oficina Lua', companyId: '3'.repeat(32) }),
    ]),
  )
  open(NEW)
  const panel = await companiesPanel()
  async function dot(name: string) {
    const link = await panel.findByRole('link', { name: new RegExp(`^${name}`) })
    return link.querySelector('[data-slot="badge"]')?.className
  }
  expect(await dot('Padaria Silva')).toContain('before:bg-success')
  expect(await dot('Mercado Sol')).toContain('before:bg-warning')
  expect(await dot('Oficina Lua')).toContain('before:bg-danger')
})

test('o painel da Central sem mais páginas não oferece "Ver todos os clientes" (critério 13)', async () => {
  server.use(...centralHub(companiesNamed('Padaria Silva')))
  open(NEW)
  const panel = await companiesPanel()
  expect(await panel.findByRole('link', { name: 'Padaria Silva, Ativo' })).toBeTruthy()
  expect(panel.queryByRole('link', { name: 'Ver todos os clientes' })).toBeNull()
})

test('o painel da Central sem clientes: "Nenhum cliente cadastrado." e "Cadastrar cliente" (critério 13)', async () => {
  server.use(...centralHub([]))
  open(NEW)
  const panel = await companiesPanel()
  expect(await panel.findByText('Nenhum cliente cadastrado.')).toBeTruthy()
  expect(panel.getByRole('link', { name: 'Cadastrar cliente' })).toBeTruthy()
  expect(panel.queryByRole('heading', { name: /clientes? cadastrados?/ })).toBeNull()
})

test('o painel diz o total do servidor acima dos clientes, mesmo com mais páginas (critério 5)', async () => {
  server.use(
    http.get('*/api/clients', () =>
      HttpResponse.json({
        clients: companiesNamed('Padaria Silva', 'Mercado Sol', 'Oficina Lua'),
        total: 120,
        next: { kind: 'MORE', page: 'p2' },
      }),
    ),
    ...centralHub([]),
  )
  open(NEW)
  const panel = await companiesPanel()
  expect(await panel.findByRole('heading', { name: '120 clientes cadastrados' })).toBeTruthy()
  expect(panel.getByRole('link', { name: 'Ver todos os clientes' })).toBeTruthy()
  const count = panel.getByRole('heading', { name: '120 clientes cadastrados' })
  const first = panel.getByRole('link', { name: 'Padaria Silva, Ativo' })
  expect(count.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('com um cliente, o painel diz "1 cliente cadastrado" (critério 6)', async () => {
  server.use(...centralHub(companiesNamed('Padaria Silva')))
  open(NEW)
  const panel = await companiesPanel()
  expect(await panel.findByRole('heading', { name: '1 cliente cadastrado' })).toBeTruthy()
})

test('cadastrar um cliente sobe o número do painel sem recarregar (critério 7)', async () => {
  const companies = companiesNamed('Padaria Silva')
  const registered = awaitingCompany()
  server.use(
    http.post('*/api/clients', () => {
      companies.push(registered)
      return HttpResponse.json(
        registerClient.success.body.parse({ client: registered, mailBounced: false }),
        { status: 201 },
      )
    }),
    ...centralHub(companies),
  )
  open(NEW)
  const panel = await companiesPanel()
  expect(await panel.findByRole('heading', { name: '1 cliente cadastrado' })).toBeTruthy()
  expect(await screen.findByText('Ele recebe um convite e entra como primeiro dono.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('CNPJ'), { target: { value: '12.abc.345/01de-35' } })
  fireEvent.change(screen.getByLabelText('Razão social'), {
    target: { value: 'Empresa Teste Ltda' },
  })
  fireEvent.change(screen.getByLabelText('Nome de exibição'), {
    target: { value: 'Empresa Teste' },
  })
  fireEvent.change(screen.getByLabelText('E-mail do administrador'), {
    target: { value: 'davi@example.test' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Cadastrar cliente' }))
  expect(await panel.findByRole('heading', { name: '2 clientes cadastrados' })).toBeTruthy()
})

test('enquanto lê os clientes, o painel mostra as linhas de esqueleto (critério 13)', async () => {
  const held = Promise.withResolvers<void>()
  server.use(
    http.get('*/api/clients', async () => {
      await held.promise
      return HttpResponse.json({ clients: [], total: 0, next: { kind: 'END' } })
    }),
    ...centralHub([]),
  )
  open(NEW)
  const panel = await companiesPanel()
  const waiting = await panel.findByRole('status')
  expect(waiting.querySelectorAll('[data-slot="sidebar-menu-skeleton"]')).toHaveLength(3)
  expect(panel.queryByRole('heading', { name: /clientes? cadastrados?/ })).toBeNull()
  held.resolve()
  expect(await panel.findByText('Nenhum cliente cadastrado.')).toBeTruthy()
})

test('com a leitura dos clientes recusada, o painel mostra a frase do Hub e a página segue aberta (critério 13)', async () => {
  server.use(
    http.get('*/api/clients', () => refusal('DATABASE_UNAVAILABLE')),
    ...centralHub([]),
  )
  open(NEW)
  const panel = await companiesPanel()
  expect((await panel.findByRole('alert')).textContent).toBe(sentenceOfCode('DATABASE_UNAVAILABLE'))
  expect(panel.queryByRole('heading', { name: /clientes? cadastrados?/ })).toBeNull()
  expect((await sheet()).getByRole('heading', { name: 'Cadastrar cliente' })).toBeTruthy()
})

test('Estado do Conexus abre seu próprio painel com o lugar atual', async () => {
  server.use(...centralHub([]))
  open('/operations/status')
  const { panel } = await centralSidebar()
  expect(panel?.getByRole('link', { name: 'Estado do Conexus' }).getAttribute('aria-current')).toBe(
    'page',
  )
  expect((await sheet()).getByRole('heading', { name: 'Estado do Conexus' })).toBeTruthy()
})

test('o operador que tem empresas abre a placa "Central. Ir para uma empresa", e escolher abre o Início dela (critério 13)', async () => {
  const company = { id: 'a'.repeat(32), name: 'Empresa Teste' }
  server.use(
    http.get('*/api/companies', () =>
      HttpResponse.json(
        listCompanies.success.body.parse({
          companies: [{ company, role: 'member' }],
          mayOperate: true,
          next: { kind: 'END' },
        }),
      ),
    ),
    ...companyRead({ role: 'member' }),
    http.get(`*/api/companies/${company.id}/projects`, () =>
      HttpResponse.json({ projects: [], next: { kind: 'END' }, databaseReady: true }),
    ),
    ...centralHub([]),
  )
  const router = open('/operations/clients')
  fireEvent.click(await screen.findByRole('button', { name: 'Central. Ir para uma empresa' }))
  expect(await screen.findByText('Ir para uma empresa')).toBeTruthy()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Empresa Teste' }))
  expect(
    await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }),
  ).toBeTruthy()
  await waitFor(() => expect(router.state.location.pathname).toBe(`/${COMPANY.nickname}`))
})

test('Estado do Conexus abre em /operations/status, na Central, e deixa Clientes (critério 13)', async () => {
  server.use(...centralHub([]))
  const router = open('/operations/clients')
  const { rail: nav } = await centralSidebar()
  fireEvent.click(await nav.findByRole('link', { name: 'Estado do Conexus' }))
  expect((await sheet()).getByRole('heading', { name: 'Estado do Conexus' })).toBeTruthy()
  expect(await screen.findByText('Conexus no ar.')).toBeTruthy()
  expect(await screen.findByText('v0.1.0')).toBeTruthy()
  expect(router.state.location.pathname).toBe('/operations/status')
  expect(nav.getByRole('link', { name: 'Estado do Conexus' }).getAttribute('aria-current')).toBe(
    'page',
  )
  expect(nav.getByRole('link', { name: 'Clientes' }).getAttribute('aria-current')).toBeNull()
})
