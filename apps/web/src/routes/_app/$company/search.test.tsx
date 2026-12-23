import { ProjectSummary } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, projectsRead } from '../../../platform/test-hub.tsx'

// The palette through the company route, which builds its groups (criterion 16): what each role
// finds, and the two ways in, Ctrl K and "Buscar", which `HubLayout` holds.
const server = hubServer()
const HOME = `/${COMPANY.nickname}`
const PROJECT = ProjectSummary.parse({
  id: '3'.repeat(32),
  name: 'Projeto 3',
  addressName: 'projeto-3',
  createdAt: '2026-10-17T12:00:00.000Z',
  appVersion: null,
  publishedVersion: null,
})

beforeEach(() => {
  globalThis.localStorage.clear()
  globalThis.localStorage.setItem(`conexus-remembered:${ANA.id}:projects.${COMPANY.id}`, PROJECT.id)
})

async function open(role: string) {
  server.use(...projectsRead({ projects: [PROJECT], databaseReady: true, mayDelete: false, role }))
  const conexus = createConexus(createMemoryHistory({ initialEntries: [HOME] }))
  render(<Conexus conexus={conexus} />)
  await screen.findByRole('link', { name: 'Conexus, ir ao Início' })
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
}

/** The palette's groups by heading, each with its entries' names. */
async function groupsOfPalette() {
  const dialog = within(await screen.findByRole('dialog', { name: 'Buscar' }))
  await dialog.findByRole('group', { name: 'Configurações' })
  const lists = dialog.getAllByRole('group').flatMap((group) => {
    const heading = document.getElementById(group.getAttribute('aria-labelledby') ?? '')
    return heading === null ? [] : [[heading.textContent, group] as const]
  })
  return Object.fromEntries(
    lists.map(([heading, group]) => [
      heading,
      within(group)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ]),
  )
}

test('o membro: a busca não tem Apps em "Ir para" nem o grupo Projetos; Ctrl K a abre com o campo em foco (critério 16)', async () => {
  await open('member')
  fireEvent.keyDown(globalThis.window, { key: 'k', ctrlKey: true })
  const field = await screen.findByPlaceholderText('Buscar ou ir para…')
  await waitFor(() => expect(document.activeElement).toBe(field))
  const groups = await groupsOfPalette()
  expect(groups['Ir para']).toEqual([
    'Início',
    'Visão geral',
    'Fontes',
    'Execuções',
    'Catálogo',
    'Consultas',
    'Configurações',
    'Integrações',
  ])
  expect(Object.keys(groups)).toEqual(['Ir para', 'Configurações'])
})

test('o dono: a busca tem Apps em "Ir para" e os Projetos recentes (critério 16)', async () => {
  await open('owner')
  fireEvent.keyDown(globalThis.window, { key: 'k', metaKey: true })
  await waitFor(async () => expect((await groupsOfPalette()).Projetos).toEqual(['Projeto 3']))
  expect((await groupsOfPalette())['Ir para']).toContain('Apps')
})

test('"Buscar" no pé do trilho abre a busca, e Esc a fecha e devolve o foco a "Buscar" (critério 16)', async () => {
  await open('owner')
  const search = screen.getByRole('button', { name: 'Buscar' })
  search.focus()
  fireEvent.click(search)
  const field = await screen.findByPlaceholderText('Buscar ou ir para…')
  await waitFor(() => expect(document.activeElement).toBe(field))
  fireEvent.keyDown(field, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Buscar' })).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(search))
  cleanup()
})
