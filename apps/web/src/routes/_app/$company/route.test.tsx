import { ConnectionList, ProjectSummary } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import type { BoundFunctions, queries } from '@testing-library/react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { beforeEach, expect, test } from 'vitest'
import { connectionsHub, pageOf, viewOf } from '../../../hub/connectors/test-hub.tsx'
import { connectionOf, MERCADO_LIVRE } from '../../../hub/connectors/utils/test-fixtures.ts'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, projectsRead } from '../../../platform/test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}`

const PROJECTS = [1, 2, 3, 4, 5, 6, 7].map((number) =>
  ProjectSummary.parse({
    id: String(number).repeat(32),
    name: `Projeto ${number}`,
    addressName: `projeto-${number}`,
    createdAt: '2026-10-17T12:00:00.000Z',
    appVersion: null,
    publishedVersion: null,
  }),
)

beforeEach(() => globalThis.localStorage.clear())

function remembered(...numbers: number[]) {
  globalThis.localStorage.setItem(
    `conexus-remembered:${ANA.id}:projects.${COMPANY.id}`,
    numbers.map((number) => String(number).repeat(32)).join(' '),
  )
}

function open(path: string, projects = PROJECTS, role = 'developer') {
  server.use(...projectsRead({ projects, databaseReady: true, mayDelete: false, role }))
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

/** The panel's collapse button: every one on the page has the same name (the panel's, the mark's own when collapsed, or the touch one below the mark). */
function toggle() {
  const [inMark] = screen.getAllByRole('button', { name: /o painel$/ })
  if (inMark === undefined) throw new Error('the rail has no collapse button')
  return inMark
}

function toggleLabel() {
  return toggle().getAttribute('aria-label')
}

/** The rail, and the panel beside it when the page has one. */
async function sidebar() {
  const nav = await screen.findByRole('navigation', { name: 'Navegação' })
  const column = nav.querySelector<HTMLElement>('[data-slot="sidebar-rail-column"]')
  if (column === null) throw new Error('the sidebar has no rail')
  const rail = within(column)
  await rail.findByRole('link', { name: 'Início' })
  const panel = nav.querySelector<HTMLElement>('[data-sidebar="sidebar"]')
  return { rail, panel: panel === null ? null : within(panel) }
}

/** The places of the rail with an address, after the mark: a planned section has none. */
function linkNames(scope: BoundFunctions<typeof queries>) {
  const [mark, ...places] = scope
    .getAllByRole('link')
    .filter((link) => link.hasAttribute('href'))
    .map((link) => link.getAttribute('aria-label') ?? link.textContent)
  expect(mark).toBe('Conexus, ir ao Início')
  return places
}

/** The places of the rail that say they are current, the mark aside. */
function currentPlaces(scope: BoundFunctions<typeof queries>) {
  return scope
    .getAllByRole('link')
    .slice(1)
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.getAttribute('aria-label') ?? link.textContent)
}

test('o membro: o trilho tem Início, Dados e Ajustes, Conversas apagada, sem Apps, Agentes nem a leitura dos Projetos; Início não tem painel (critérios 7 e 8; critério 9 do #2265)', async () => {
  const asked: string[] = []
  server.events.on('request:start', ({ request }) => asked.push(new URL(request.url).pathname))
  open(HOME, PROJECTS, 'member')
  const { rail, panel } = await sidebar()
  expect(linkNames(rail)).toEqual(['Início', 'Dados', 'Ajustes'])
  expect(rail.getByRole('link', { name: 'Conversas' }).getAttribute('aria-disabled')).toBe('true')
  expect(rail.queryByRole('link', { name: 'Agentes' })).toBeNull()
  expect(await screen.findByText(/^Nenhum app ainda\./)).toBeTruthy()
  expect(asked).not.toContain(`/api/companies/${COMPANY.id}/projects`)
  expect(rail.getByRole('button', { name: 'Avisos' })).toBeTruthy()
  expect(rail.getByRole('button', { name: 'Conta de Ana Lima' })).toBeTruthy()
  expect(currentPlaces(rail)).toEqual(['Início'])
  expect(rail.getByRole('link', { name: 'Ajustes' }).getAttribute('href')).toBe(`${HOME}/settings`)
  expect(rail.getByText('Empresa Teste')).toBeTruthy()
  expect(panel).toBeNull()
  expect(screen.queryByRole('button', { name: /o painel$/ })).toBeNull()
  expect(screen.getByRole('main')).toBeTruthy()
})

test('quem constrói: o trilho tem Início, Dados, Apps e Ajustes, com Conversas e Agentes apagados, um só deles atual, e no pé Avisos antes de Ajustes (critério 7; critério 9 do #2265)', async () => {
  for (const role of ['owner', 'developer']) {
    open(HOME, PROJECTS, role)
    const { rail } = await sidebar()
    expect(linkNames(rail)).toEqual(['Início', 'Dados', 'Apps', 'Ajustes'])
    for (const name of ['Conversas', 'Agentes']) {
      expect(rail.getByRole('link', { name }).getAttribute('aria-disabled'), name).toBe('true')
    }
    expect(currentPlaces(rail)).toEqual(['Início'])
    const notices = rail.getByRole('button', { name: /^Avisos/ })
    const settings = rail.getByRole('link', { name: 'Ajustes' })
    expect(
      notices.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    cleanup()
  }
})

test('cada lugar do trilho mostra o nome embaixo do ícone, do alto ao pé: Início, Dados, Apps, Buscar, Avisos, Ajustes (critério 1 da correção)', async () => {
  open(HOME, PROJECTS, 'owner')
  const { rail } = await sidebar()
  const names = ['Início', 'Dados', 'Apps', 'Buscar', 'Avisos', 'Ajustes']
  const tiles = names.map((name) =>
    rail.getByRole(
      name === 'Início' || name === 'Dados' || name === 'Apps' || name === 'Ajustes'
        ? 'link'
        : 'button',
      { name },
    ),
  )
  for (const [at, tile] of tiles.entries()) {
    const [icon, label] = [...tile.children]
    expect(icon?.getAttribute('data-slot'), names[at]).toBe('rail-icon')
    expect(label?.textContent, names[at]).toBe(names[at])
  }
  expect(screen.queryByRole('tooltip')).toBeNull()
})

test('Apps abre o painel com Todos os projetos e os Recentes; Dados, com a navegação das páginas de Dados (critério 8)', async () => {
  remembered(3)
  open(`${HOME}/projects`)
  const apps = await sidebar()
  expect(currentPlaces(apps.rail)).toEqual(['Apps'])
  expect(apps.panel?.getByRole('link', { name: 'Todos os projetos' })).toBeTruthy()
  expect(await apps.panel?.findByRole('link', { name: 'Projeto 3' })).toBeTruthy()
  expect(apps.panel?.getByText('Recentes')).toBeTruthy()
  cleanup()
  server.use(http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([])))
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json({ lake: 'CURRENT', lastRun: null, tables: [] }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, () =>
      HttpResponse.json([]),
    ),
  )
  open(`${HOME}/data`)
  const data = await sidebar()
  expect(currentPlaces(data.rail)).toEqual(['Dados'])
  expect(data.panel?.getByRole('heading', { name: 'Dados' })).toBeTruthy()
})

/** The remembered Projetos the Projeto's own header lists first, in order, nothing else (criterion 16). */
async function recents(count: number) {
  fireEvent.click(await screen.findByRole('combobox', { name: /Trocar de Projeto/ }))
  const group = within(await screen.findByRole('group', { name: 'Projetos recentes' }))
  await waitFor(() => expect(group.getAllByRole('option')).toHaveLength(count))
  return group.getAllByRole('option').map((item) => item.textContent)
}

test('os Projetos recentes do cabeçalho do Projeto: só os lembrados que seguem na lista, na ordem em que foram abertos, sem completar com os primeiros (critério 16)', async () => {
  remembered(7, 3, 6)
  const router = open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  expect(await recents(4)).toEqual(['Projeto 1', 'Projeto 7', 'Projeto 3', 'Projeto 6'])
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('entrando num Projeto sem nada lembrado, o seletor já montado do cabeçalho lista esse Projeto entre os recentes (roteiro de uso 5)', async () => {
  const router = open(`${HOME}/projects`)
  fireEvent.click(await screen.findByRole('link', { name: /Projeto 1/ }))
  await waitFor(() => {
    const trigger = screen.getByRole('combobox', { name: 'Trocar de Projeto. Agora: Projeto 1' })
    if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger)
    expect(screen.getByRole('group', { name: 'Projetos recentes' })).toBeTruthy()
  })
  const group = within(screen.getByRole('group', { name: 'Projetos recentes' }))
  expect(group.getAllByRole('option').map((item) => item.textContent)).toEqual(['Projeto 1'])
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('um Projeto lembrado que o Hub já não acha fica de fora, e o que existe fora da primeira página aparece com o nome lido à parte (critério 16)', async () => {
  globalThis.localStorage.setItem(
    `conexus-remembered:${ANA.id}:projects.${COMPANY.id}`,
    `${'9'.repeat(32)} ${'4'.repeat(32)}`,
  )
  const router = open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  const shown = await recents(2)
  expect(shown).toContain('Projeto 4')
  expect(shown).not.toContain('Projeto 9')
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('dentro de um Projeto Apps segue atual, a lista é a do Projeto e Todos os projetos volta; Ctrl+B a recolhe e, ao sair, Início não tem painel (critérios 4 e 9)', async () => {
  const router = open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  await screen.findAllByRole('heading', { name: 'Projeto 1' })
  const { rail, panel } = await sidebar()
  expect(toggleLabel()).toBe('Recolher o painel')
  expect(panel?.getByRole('link', { name: 'Construir' })).toBeTruthy()
  expect(currentPlaces(rail)).toEqual(['Apps'])
  expect(panel?.getByRole('link', { name: 'Todos os projetos' }).getAttribute('href')).toBe(
    `${HOME}/projects`,
  )

  fireEvent.keyDown(globalThis.window, { key: 'b', ctrlKey: true })
  await waitFor(() => expect(toggleLabel()).toBe('Expandir o painel'))
  fireEvent.click(toggle())
  await waitFor(() => expect(toggleLabel()).toBe('Recolher o painel'))

  fireEvent.click(rail.getByRole('link', { name: 'Início' }))
  await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ })
  expect(router.state.location.pathname).toBe(HOME)
  expect(screen.queryByRole('link', { name: 'Construir' })).toBeNull()
  expect((await sidebar()).panel).toBeNull()
})

test('o lugar atual é um só: em Integrações, Ajustes é o atual do trilho e o painel de Configurações marca Integrações (critério 12)', async () => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/connections`, () =>
      HttpResponse.json(
        ConnectionList.parse({
          connectors: [],
          connections: [],
          mayManage: false,
        }),
      ),
    ),
  )
  open(`${HOME}/integrations`)
  const { rail, panel } = await sidebar()
  expect(linkNames(rail)).not.toContain('Integrações')
  expect(currentPlaces(rail)).toEqual(['Ajustes'])
  const integrations = await panel?.findByRole('link', { name: 'Integrações' })
  expect(integrations?.getAttribute('aria-current')).toBe('page')
  expect(panel?.getByRole('heading', { name: 'Configurações' })).toBeTruthy()
  expect(await screen.findByRole('heading', { name: 'Integrações' })).toBeTruthy()
})

test('na página de uma ligação, o painel de Configurações segue marcando Integrações (critério 12)', async () => {
  const store = connectionOf({ connector: 'mercado-livre', name: 'Loja A' })
  server.use(
    ...connectionsHub(viewOf({ connections: [store], connectors: [MERCADO_LIVRE] })).handlers,
  )
  open(pageOf(store))
  const { rail, panel } = await sidebar()
  expect(currentPlaces(rail)).toEqual(['Ajustes'])
  const integrations = await panel?.findByRole('link', { name: 'Integrações' })
  expect(integrations?.getAttribute('aria-current')).toBe('page')
})

test('fora do Projeto a barra começa aberta (critério 4)', async () => {
  server.use(http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([])))
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json({ lake: 'CURRENT', lastRun: null, tables: [] }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, () =>
      HttpResponse.json([]),
    ),
  )
  open(`${HOME}/data`)
  await screen.findByRole('link', { name: 'Conexus, ir ao Início' })
  await waitFor(() => expect(toggleLabel()).toBe('Recolher o painel'))
})

test('aberta, a marca é o link do Início e o botão de recolher está no painel; recolhida, o de expandir toma o lugar da marca, com o foco (design V30)', async () => {
  open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  const { rail, panel } = await sidebar()
  const mark = rail.getByRole('link', { name: 'Conexus, ir ao Início' })
  expect(mark.getAttribute('href')).toBe(HOME)
  const collapse = panel?.getByRole('button', { name: 'Recolher o painel' })
  if (collapse === undefined) throw new Error('the panel has no collapse button')
  expect(
    mark.closest('[data-slot="sidebar-brand"]')?.querySelector('[data-sidebar=toggle]'),
  ).toBeNull()
  collapse.focus()
  fireEvent.click(collapse)
  await waitFor(() => expect(toggleLabel()).toBe('Expandir o painel'))
  const expand = document.querySelector<HTMLElement>(
    '[data-slot="sidebar-brand"] [data-sidebar=toggle]',
  )
  if (expand === null) throw new Error('the mark has no expand button')
  expect(expand.getAttribute('aria-label')).toBe('Expandir o painel')
  expect(document.activeElement).toBe(expand)
  fireEvent.click(expand)
  await waitFor(() => expect(toggleLabel()).toBe('Recolher o painel'))
  expect(document.querySelector('[data-slot="sidebar-brand"] [data-sidebar=toggle]')).toBeNull()
  expect(rail.getByRole('link', { name: 'Início' })).toBeTruthy()
})

test('aberta, um clique na marca vai ao Início (a decisão do fundador de 2026-12-11)', async () => {
  const router = open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  const { rail } = await sidebar()
  fireEvent.click(rail.getByRole('link', { name: 'Conexus, ir ao Início' }))
  await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ })
  expect(router.state.location.pathname).toBe(HOME)
})

test('Ctrl B num campo de texto não recolhe o painel; fora dele, recolhe (critério 2)', async () => {
  open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  await sidebar()
  const field = document.createElement('input')
  document.body.append(field)
  fireEvent.keyDown(field, { key: 'b', ctrlKey: true })
  expect(toggleLabel()).toBe('Recolher o painel')
  field.remove()
  fireEvent.keyDown(globalThis.window, { key: 'b', ctrlKey: true })
  await waitFor(() => expect(toggleLabel()).toBe('Expandir o painel'))
})
