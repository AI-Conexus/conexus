import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead } from '../../../platform/test-hub.tsx'
import { versionsRead } from '../../../platform/test-hub-versions.tsx'

const server = hubServer()
const PROJECT = `/${COMPANY.nickname}/projects/${PEDIDOS.addressName}`

beforeEach(() => server.use(versionsRead({ versions: [] })))

async function groups(role: string): Promise<[string, string[]][]> {
  server.use(...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true, role }))
  const conexus = createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))
  render(<Conexus conexus={conexus} />)
  const nav = await screen.findByRole('navigation', { name: 'Navegação' })
  await within(nav).findByRole('combobox', { name: 'Trocar de Projeto. Agora: Pedidos' })
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
  const list = nav.querySelector<HTMLElement>('[data-sidebar="sidebar"]')
  if (list === null) throw new Error('the sidebar has no list')
  return [...list.querySelectorAll<HTMLElement>('[data-slot="sidebar-group"]')].map((group) => [
    group.querySelector('[data-slot="sidebar-group-label"]')?.textContent ?? '',
    within(group)
      .getAllByRole('link')
      .map((link) => link.textContent ?? ''),
  ])
}

test('o dono vê Todos os projetos, depois três grupos com título, os seis itens na ordem do mapa', async () => {
  expect(await groups('owner')).toEqual([
    ['', ['Todos os projetos']],
    ['O app', ['Construir']],
    ['Dados', ['Integrações', 'Dados']],
    ['O Projeto', ['Quem usa o app', 'Pessoas no Projeto', 'Sobre']],
  ])
})

test('o membro vê "Dados" só com Integrações, e nenhum título sem item', async () => {
  expect(await groups('member')).toEqual([
    ['', ['Todos os projetos']],
    ['O app', ['Construir']],
    ['Dados', ['Integrações']],
    ['O Projeto', ['Quem usa o app', 'Pessoas no Projeto', 'Sobre']],
  ])
})

test('dentro de um Projeto, Apps segue atual no trilho e Todos os projetos leva de volta à lista (critério 9)', async () => {
  await groups('owner')
  const nav = screen.getByRole('navigation', { name: 'Navegação' })
  const rail = nav.querySelector<HTMLElement>('[data-slot="sidebar-rail-column"]')
  if (rail === null) throw new Error('the sidebar has no rail')
  expect(within(rail).getByRole('link', { name: 'Apps' }).getAttribute('aria-current')).toBe('page')
  const back = within(nav).getByRole('link', { name: 'Todos os projetos' })
  expect(back.getAttribute('href')).toBe(`/${COMPANY.nickname}/projects`)
  expect(back.getAttribute('aria-current')).toBeNull()
})
