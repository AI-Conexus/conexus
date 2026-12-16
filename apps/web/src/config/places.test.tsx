import { ConnectionList } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NetworkIcon } from 'lucide-react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../main.tsx'
import { COMPANY } from '../platform/fixtures.ts'
import { i18n } from '../platform/i18n.ts'
import { hubServer, projectsRead } from '../platform/test-hub.tsx'
import { mayOf } from '../platform/test-may.ts'
import type { LivePlace, Place } from './places.ts'
import {
  PLACES,
  panelPlacesFor,
  placeOf,
  placesFor,
  SECTIONS,
  sectionOf,
  sectionsFor,
} from './places.ts'

const server = hubServer()
const HOME = `/${COMPANY.nickname}`

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function serve(role: string) {
  server.use(
    ...projectsRead({ projects: [], databaseReady: true, mayDelete: false, role }),
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([])),
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json({ lake: 'CURRENT', lastRun: null, tables: [] }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, () =>
      HttpResponse.json([]),
    ),
    http.get(`*/api/companies/${COMPANY.id}/connections`, () =>
      HttpResponse.json(
        ConnectionList.parse({ connectors: [], connections: [], mayManage: false }),
      ),
    ),
  )
}

/** The rail's section names, planned ones included, and the addresses of every link in the rail and the panel. */
async function seen(path: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  const nav = await screen.findByRole('navigation', { name: 'Navegação' })
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
  const rail = nav.querySelector<HTMLElement>('[data-slot="sidebar-sections"]')
  const names = [...(rail?.querySelectorAll('a, [role=link]') ?? [])].map(
    (link) => link.textContent,
  )
  const foot = [...nav.querySelectorAll<HTMLElement>('[data-slot="sidebar-rail-column"] a')]
  const panel = [...nav.querySelectorAll<HTMLElement>('[data-sidebar="sidebar"] a')]
  const hrefs = [...foot, ...panel].map((link) => link.getAttribute('href'))
  cleanup()
  return { names, hrefs }
}

/** The addresses of the palette's "Ir para", opened by Ctrl K, after `typed` when given. */
async function goTo(path: string, typed?: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  await screen.findByRole('navigation', { name: 'Navegação' })
  fireEvent.keyDown(globalThis.window, { key: 'k', ctrlKey: true })
  const field = await screen.findByPlaceholderText('Buscar ou ir para…')
  if (typed !== undefined) {
    fireEvent.change(field, { target: { value: typed } })
    await waitFor(() =>
      expect(screen.getAllByRole('option').map((one) => one.textContent)).toEqual([typed]),
    )
  }
  const group = within(await screen.findByRole('group', { name: 'Ir para' }))
  const hrefs = group.getAllByRole('option').map((option) => option.getAttribute('href'))
  cleanup()
  return hrefs
}

/** Where a place's section opens, so its panel is drawn. */
const OPENS: Record<string, string> = {
  home: HOME,
  data: `${HOME}/data`,
  apps: `${HOME}/projects`,
  settings: `${HOME}/integrations`,
}

function hrefOf(place: LivePlace) {
  return (place.to ?? '').replace('$company', COMPANY.nickname)
}

for (const role of ['owner', 'member']) {
  test(`${role}: o trilho tem as seções de sectionsFor, e cada lugar de placesFor é um link no trilho ou no painel da sua seção e está no "Ir para" da busca (critério 10)`, async () => {
    serve(role)
    const may = mayOf(role)
    const top = sectionsFor(may).filter((section) => section.slot === 'top')
    const { names } = await seen(HOME)
    expect(names).toEqual(top.map((section) => i18n.t(section.label)))
    for (const place of placesFor(may)) {
      const opened = OPENS[place.section]
      if (opened === undefined) throw new Error(`no address opens ${place.section}`)
      expect((await seen(opened)).hrefs, place.id).toContain(hrefOf(place))
    }
    expect(await goTo(HOME)).toEqual(placesFor(may).map(hrefOf))
  })
}

test('um lugar novo em PLACES aparece no painel da sua seção, e a busca o acha pelo nome (critério 10)', async () => {
  serve('owner')
  const network: Place = {
    id: 'network',
    section: 'settings',
    status: { kind: 'live' },
    to: '/$company/settings/network',
    label: 'nav.recent',
    icon: NetworkIcon,
  }
  // The one filter every reader goes through (`placesFor`) sees the list with the new place.
  vi.spyOn(PLACES, 'filter').mockImplementation((keep) => [...PLACES, network].filter(keep))
  expect((await seen(`${HOME}/integrations`)).hrefs).toContain(hrefOf(network))
  expect(await goTo(HOME, 'Recentes')).toEqual([hrefOf(network)])
})

test('sectionOf: Início só no endereço da empresa, cada outro lugar pelo prefixo (critério 12)', () => {
  expect(sectionOf('/empresa-a')).toBe('home')
  expect(sectionOf('/empresa-a/')).toBe('home')
  expect(sectionOf('/empresa-a/integrations')).toBe('settings')
  expect(sectionOf('/empresa-a/integrations/c')).toBe('settings')
  expect(sectionOf('/empresa-a/data/bronze/notas')).toBe('data')
  expect(sectionOf('/empresa-a/projects/p/about')).toBe('apps')
  expect(sectionOf('/empresa-a/settings/people')).toBe('settings')
  // The first entry and the Hub's own words are not a company's address (#2136).
  expect(sectionOf(`/welcome/${'a'.repeat(32)}`)).toBeUndefined()
  expect(sectionOf('/operations')).toBeUndefined()
  expect(sectionOf('/operations/clients')).toBeUndefined()
  expect(sectionOf('/login')).toBeUndefined()
  expect(placeOf('/empresa-a')?.id).toBe('home')
  expect(placeOf('/empresa-a/integrations/c')?.id).toBe('integrations')
  expect(placeOf('/empresa-a/settings/people')?.id).toBe('settings')
  expect(placeOf('/empresa-a/data')?.id).toBe('data')
  expect(placeOf('/empresa-a/data/catalog')?.id).toBe('catalog')
  expect(placeOf('/empresa-a/data/bronze/notas')?.id).toBe('catalog')
  expect(placeOf('/empresa-a/data/explorer')?.id).toBe('explorer')
})

test('placesFor é o único filtro: Apps e Agentes só para quem constrói, e as seções planejadas no trilho e nunca na busca (critério 9)', () => {
  expect(placesFor(mayOf('member')).map((place) => place.id)).not.toContain('apps')
  expect(placesFor(mayOf('owner')).map((place) => place.id)).toContain('apps')
  expect(sectionsFor(mayOf('member')).map((section) => section.id)).toEqual([
    'home',
    'chats',
    'data',
    'settings',
  ])
  expect(sectionsFor(mayOf('owner')).map((section) => section.id)).toEqual([
    'home',
    'chats',
    'data',
    'agents',
    'apps',
    'settings',
  ])
  const sections = new Set(placesFor(mayOf('owner')).map((place) => place.section))
  expect(sections.has('chats') || sections.has('agents')).toBe(false)
})

test('cada seção viva de SECTIONS tem um lugar em PLACES: nenhuma seção sem tela (web W31)', () => {
  for (const section of SECTIONS.filter((one) => one.status.kind === 'live')) {
    expect(
      PLACES.some((place) => place.section === section.id),
      section.id,
    ).toBe(true)
  }
})

test('um lugar planejado não é lugar de endereço nem entrada da busca, e nenhuma seção repete um ícone (critério 4)', () => {
  const planned = PLACES.filter((place) => place.status.kind === 'planned')
  expect(planned.map((place) => place.id)).toEqual(['sources', 'runs', 'knowledge', 'lineage'])
  const reached = placesFor(mayOf('owner')).map((place) => place.id)
  for (const place of planned) expect(reached, place.id).not.toContain(place.id)
  expect(placeOf('/empresa-a/data/sources')?.id).toBe('data')
  for (const section of SECTIONS) {
    const icons = PLACES.filter((place) => place.section === section.id).map((place) => place.icon)
    expect(new Set(icons).size, section.id).toBe(icons.length)
  }
})

test('o atalho não é lugar de endereço: Registro de leituras e Permissões são de Configurações, e só na busca de Configurações (critério 26)', async () => {
  expect(placeOf('/empresa-a/settings/data-reads')?.id).toBe('settings')
  expect(placeOf('/empresa-a/settings/access')?.id).toBe('settings')
  expect(sectionOf('/empresa-a/settings/access')).toBe('settings')
  const reached = placesFor(mayOf('owner')).map((place) => place.id)
  expect(reached).not.toContain('readRecord')
  expect(reached).not.toContain('permissions')
  serve('owner')
  const hrefs = await goTo(HOME)
  expect(hrefs).not.toContain(`/${COMPANY.nickname}/settings/data-reads`)
})

test('o painel declarado lê o mesmo filtro: Governar só para quem lê o registro ou dá permissões (critério 6)', () => {
  function ids(role: string) {
    return panelPlacesFor(mayOf(role), 'data').map((place) => place.id)
  }
  expect(ids('owner')).toEqual([
    'data',
    'sources',
    'runs',
    'catalog',
    'explorer',
    'knowledge',
    'treatments',
    'lineage',
    'readRecord',
    'permissions',
  ])
  expect(ids('member')).not.toContain('readRecord')
  expect(ids('member')).not.toContain('permissions')
})
