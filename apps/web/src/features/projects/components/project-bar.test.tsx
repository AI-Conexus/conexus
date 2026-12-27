import { createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead } from '../../../platform/test-hub.tsx'
import { versionsRead } from '../../../platform/test-hub-versions.tsx'

const server = hubServer()
const HOUSE = `/${COMPANY.nickname}`
const PROJECT = `${HOUSE}/projects/${PEDIDOS.addressName}`

beforeEach(() => server.use(versionsRead({ versions: [] })))

function open(path: string, seen: { mayDelete?: boolean; role?: string } = {}) {
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true, ...seen }),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus
}

async function sidebar() {
  return await screen.findByRole('navigation', { name: 'Navegação' })
}

/** The Projeto's or the company's list, beside the rail. */
async function bar() {
  const list = (await sidebar()).querySelector<HTMLElement>('[data-sidebar="sidebar"]')
  if (list === null) throw new Error('the sidebar has no list')
  return within(list)
}

/** The rail of places. */
async function rail() {
  const column = (await sidebar()).querySelector<HTMLElement>('[data-slot="sidebar-rail-column"]')
  if (column === null) throw new Error('the sidebar has no rail')
  return within(column)
}

test('dentro do Projeto o trilho continua e a lista é a do Projeto: o nome com a troca, Todos os projetos, Construir, Integrações, Dados, Quem usa o app, Pessoas no Projeto, Sobre', async () => {
  const { router } = open(PROJECT)
  const list = await bar()
  expect(
    await list.findByRole('combobox', { name: 'Trocar de Projeto. Agora: Pedidos' }),
  ).toBeTruthy()
  const entries = list.getAllByRole('link').map((link) => link.textContent)
  expect(entries).toEqual([
    'Todos os projetos',
    'Construir',
    'Integrações',
    'Dados',
    'Quem usa o app',
    'Pessoas no Projeto',
    'Sobre',
  ])
  expect(screen.queryByText(/em breve/i)).toBeNull()
  expect(list.queryByText('Projetos recentes')).toBeNull()
  expect(list.getByRole('link', { name: 'Construir' }).getAttribute('aria-current')).toBe('page')
  const places = await rail()
  expect(places.getByRole('link', { name: 'Apps' }).getAttribute('aria-current')).toBe('page')
  expect(places.getByRole('link', { name: 'Início' })).toBeTruthy()
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('o membro não vê Dados na barra do Projeto (steps 24.2 e 24.3, capacidade 1)', async () => {
  const { router } = open(PROJECT, { role: 'member' })
  const list = await bar()
  await list.findByRole('combobox', { name: 'Trocar de Projeto. Agora: Pedidos' })
  expect(list.queryByRole('link', { name: 'Dados' })).toBeNull()
  expect(list.getByRole('link', { name: 'Integrações' })).toBeTruthy()
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('as outras páginas do Projeto não marcam Construir como o lugar atual', async () => {
  for (const page of ['about', 'access']) {
    cleanup()
    const { router } = open(`${PROJECT}/${page}`)
    const construir = (await bar()).getByRole('link', { name: 'Construir' })
    expect(construir.getAttribute('aria-current')).toBeNull()
    await waitFor(() => expect(router.state.status).toBe('idle'))
  }
})

function noPanel(nav: HTMLElement) {
  expect(nav.querySelector('[data-sidebar="sidebar"]')).toBeNull()
}

test('fora do Projeto, no Início, não há painel nem as entradas do Projeto', async () => {
  open(HOUSE)
  expect(await (await rail()).findByRole('link', { name: 'Apps' })).toBeTruthy()
  noPanel(await sidebar())
  expect(screen.queryByRole('link', { name: 'Sobre' })).toBeNull()
})

test('as entradas levam aos endereços próprios e marcam onde a pessoa está', async () => {
  const { router } = open(PROJECT)
  fireEvent.click(await (await bar()).findByRole('link', { name: 'Sobre' }))
  await waitFor(() => expect(router.state.location.pathname).toBe(`${PROJECT}/about`))
  expect(
    (await bar()).getByRole('link', { name: 'Construir' }).getAttribute('aria-current'),
  ).toBeNull()
  expect(await screen.findByRole('tab', { name: 'Versões' })).toBeTruthy()
  fireEvent.click((await bar()).getByRole('link', { name: 'Quem usa o app' }))
  await waitFor(() => expect(router.state.location.pathname).toBe(`${PROJECT}/access`))
  fireEvent.click((await rail()).getByRole('link', { name: 'Início' }))
  await waitFor(() => expect(router.state.location.pathname).toBe(HOUSE))
  await waitFor(() => expect(router.state.status).toBe('idle'))
  noPanel(await sidebar())
  expect(screen.queryByRole('link', { name: 'Sobre' })).toBeNull()
})

test('o Sobre tem as duas partes e a parte fica no endereço', async () => {
  const { router } = open(`${PROJECT}/about`)
  fireEvent.click(await screen.findByRole('tab', { name: 'Versões' }))
  expect(await screen.findByRole('heading', { name: 'Versões' })).toBeTruthy()
  expect(router.state.location.search).toEqual({ part: 'versions' })
})

test('o endereço antigo: cada ?lens=project leva à página nova, trocando a história', async () => {
  for (const [old, now] of [
    ['?lens=project&section=access', `${PROJECT}/access`],
    ['?lens=project&section=versions', `${PROJECT}/about?part=versions`],
    ['?lens=project', `${PROJECT}/about`],
    ['?lens=project&section=about', `${PROJECT}/about`],
  ] as const) {
    const { router } = open(`${PROJECT}${old}`)
    await waitFor(() => expect(router.state.location.href).toBe(now))
    expect(router.history.length).toBe(1)
    await waitFor(() => expect(router.state.status).toBe('idle'))
    cleanup()
  }
})

test('o endereço antigo da aba Código, e um lens que não é nosso, abrem a Prévia', async () => {
  for (const lens of ['code', 'codigo']) {
    const { router } = open(`${PROJECT}?lens=${lens}`)
    expect(await screen.findByText(/Ainda não há uma prévia disponível/)).toBeTruthy()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(router.state.location.pathname).toBe(PROJECT)
    await waitFor(() => expect(router.state.status).toBe('idle'))
    cleanup()
  }
})

test('um Projeto que o Hub não acha, nos endereços novos: não encontrado', async () => {
  server.use(...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true }))
  const other = `${HOUSE}/projects/${'z'.repeat(32)}`
  for (const page of ['about', 'access']) {
    render(
      <Conexus
        conexus={createConexus(createMemoryHistory({ initialEntries: [`${other}/${page}`] }))}
      />,
    )
    expect(
      await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
    ).toBeTruthy()
    cleanup()
  }
})
