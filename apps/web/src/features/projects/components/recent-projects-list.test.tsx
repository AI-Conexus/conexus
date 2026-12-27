import { ProjectSummary } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { beforeEach, expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, projectsRead, refusal } from '../../../platform/test-hub.tsx'

const server = hubServer()
const PROJECTS = `/${COMPANY.nickname}/projects`
const PEDIDOS = ProjectSummary.parse({
  id: '3'.repeat(32),
  name: 'Pedidos',
  addressName: 'pedidos',
  createdAt: '2026-10-17T12:00:00.000Z',
  appVersion: null,
  publishedVersion: null,
})

beforeEach(() => {
  globalThis.localStorage.clear()
  globalThis.localStorage.setItem(`conexus-remembered:${ANA.id}:projects.${COMPANY.id}`, PEDIDOS.id)
})

/** The Apps panel, beside the rail. */
async function panel() {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [PROJECTS] }))
  render(<Conexus conexus={conexus} />)
  const nav = await screen.findByRole('navigation', { name: 'Navegação' })
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
  const list = nav.querySelector<HTMLElement>('[data-sidebar="sidebar"]')
  if (list === null) throw new Error('Apps has no panel')
  return within(list)
}

test('o painel de Apps: Todos os projetos, depois os Recentes que a pessoa abriu (critério 8)', async () => {
  server.use(...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false }))
  const apps = await panel()
  expect(apps.getByRole('link', { name: 'Todos os projetos' }).getAttribute('href')).toBe(PROJECTS)
  expect(await apps.findByText('Recentes')).toBeTruthy()
  expect(apps.getByRole('link', { name: 'Pedidos' }).getAttribute('href')).toBe(
    `${PROJECTS}/${PEDIDOS.addressName}`,
  )
})

test('se a leitura dos Projetos falha, fica Todos os projetos e o grupo dos Recentes sai (critério 8)', async () => {
  server.use(...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false }))
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/projects`, () => refusal('DATABASE_UNAVAILABLE')),
  )
  const apps = await panel()
  expect(apps.getByRole('link', { name: 'Todos os projetos' })).toBeTruthy()
  expect(apps.queryByText('Recentes')).toBeNull()
  expect(apps.queryByRole('link', { name: 'Pedidos' })).toBeNull()
})
