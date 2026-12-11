import { ConnectionList, ProjectSummary } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import type { BoundFunctions, queries } from '@testing-library/react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { beforeEach, expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../../main.tsx'
import { ANA, COMPANY } from '../../../../platform/fixtures.ts'
import { hubServer, projectsRead } from '../../../../platform/test-hub.tsx'

const server = hubServer()
const HOME = `/companies/${COMPANY.id}`

const PROJECTS = [1, 2, 3, 4, 5, 6, 7].map((number) =>
  ProjectSummary.parse({
    id: String(number).repeat(32),
    name: `Projeto ${number}`,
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

/** The button in the mark's place (the touch one below it comes second, with the same name). */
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

/** The places of the rail, after the mark. */
function linkNames(scope: BoundFunctions<typeof queries>) {
  const [mark, ...places] = scope
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label') ?? link.textContent)
  expect(mark).toBe('Conexus, ir ao Início')
  return places
}

test('o membro: o trilho tem Início, Integrações, Dados, Configurações e a conta, sem Projetos nem a leitura deles; a lista é a da dona, sem Projetos recentes (critérios 3, 5 e 9)', async () => {
  const asked: string[] = []
  server.events.on('request:start', ({ request }) => asked.push(new URL(request.url).pathname))
  open(HOME, PROJECTS, 'member')
  const { rail, panel } = await sidebar()
  expect(linkNames(rail)).toEqual(['Início', 'Integrações', 'Dados', 'Configurações'])
  expect(await screen.findByText(/^Nenhum app ainda\./)).toBeTruthy()
  expect(asked).not.toContain(`/api/companies/${COMPANY.id}/projects`)
  expect(rail.getByRole('button', { name: 'Conta de Ana Lima' })).toBeTruthy()
  expect(rail.getByRole('link', { name: 'Início' }).getAttribute('aria-current')).toBe('page')
  expect(rail.getByRole('link', { name: 'Configurações' }).getAttribute('href')).toBe(
    `${HOME}/settings`,
  )
  expect(rail.getByText('Empresa Teste')).toBeTruthy()
  expect(panel).toBeNull()
  expect(screen.queryByRole('button', { name: /o painel$/ })).toBeNull()
  expect(screen.queryByText('Projetos recentes')).toBeNull()
  expect(screen.getByRole('main')).toBeTruthy()
})

test('o desenvolvedor: o trilho tem Dados depois de Integrações, como a dona', async () => {
  open(HOME, PROJECTS, 'developer')
  const developer = await sidebar()
  expect(linkNames(developer.rail)).toEqual([
    'Início',
    'Projetos',
    'Integrações',
    'Dados',
    'Configurações',
  ])
})

test('o trilho da dona tem Dados logo depois de Integrações, e o membro também vê Dados', async () => {
  open(HOME, PROJECTS, 'owner')
  const owner = await sidebar()
  expect(linkNames(owner.rail)).toEqual([
    'Início',
    'Projetos',
    'Integrações',
    'Dados',
    'Configurações',
  ])
  expect(owner.panel).toBeNull()
  expect(screen.queryByText('Projetos recentes')).toBeNull()
  cleanup()
  open(HOME, PROJECTS, 'member')
  const member = await sidebar()
  expect(member.rail.getByRole('link', { name: 'Dados' })).toBeTruthy()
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

test('dentro de um Projeto o trilho fica e a lista é a do Projeto; Ctrl+B a recolhe e, ao sair, a da empresa volta (critérios 4 e 11)', async () => {
  const router = open(`${HOME}/projects/${PROJECTS[0]?.id}`)
  await screen.findAllByRole('heading', { name: 'Projeto 1' })
  const { rail, panel } = await sidebar()
  expect(toggleLabel()).toBe('Recolher o painel')
  expect(panel?.getByRole('link', { name: 'Construir' })).toBeTruthy()
  expect(rail.getByRole('link', { name: 'Projetos' }).getAttribute('aria-current')).toBe('page')

  fireEvent.keyDown(globalThis.window, { key: 'b', ctrlKey: true })
  await waitFor(() => expect(toggleLabel()).toBe('Expandir o painel'))
  fireEvent.click(toggle())
  await waitFor(() => expect(toggleLabel()).toBe('Recolher o painel'))

  fireEvent.click(rail.getByRole('link', { name: 'Início' }))
  await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ })
  expect(router.state.location.pathname).toBe(HOME)
  expect(screen.queryByRole('link', { name: 'Construir' })).toBeNull()
})

test('Integrações no trilho: depois de Projetos, ativa na página, e Configurações não (critérios 5 e 19)', async () => {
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
  const { rail } = await sidebar()
  const names = linkNames(rail)
  expect(names.indexOf('Integrações')).toBe(names.indexOf('Projetos') + 1)
  expect(rail.getByRole('link', { name: 'Integrações' }).getAttribute('aria-current')).toBe('page')
  expect(rail.getByRole('link', { name: 'Configurações' }).getAttribute('aria-current')).toBeNull()
  expect(await screen.findByRole('heading', { name: 'Integrações' })).toBeTruthy()
})

test('fora do Projeto a barra começa aberta (critério 4)', async () => {
  server.use(http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([])))
  open(`${HOME}/data`)
  await screen.findByRole('link', { name: 'Conexus, ir ao Início' })
  await waitFor(() => expect(toggleLabel()).toBe('Recolher o painel'))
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
