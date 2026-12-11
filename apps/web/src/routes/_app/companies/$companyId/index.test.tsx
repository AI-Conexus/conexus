import { listCompanyApps, ProjectSummary } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import { delay, HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../../main.tsx'
import { COMPANY } from '../../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../../../platform/test-hub.tsx'

const server = hubServer()
const ADDRESS = 'pedidos--empresa-teste.apps.example.test'
const ESTOQUE = ProjectSummary.parse({
  ...PEDIDOS,
  id: 'e'.repeat(32),
  name: 'Estoque',
  addressName: 'estoque',
})

function open(role: string, answer?: () => Response | Promise<Response>) {
  server.use(...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false, role }))
  if (answer) server.use(http.get(`*/api/companies/${COMPANY.id}/apps`, answer))
  const history = createMemoryHistory({ initialEntries: [`/companies/${COMPANY.id}`] })
  render(<Conexus conexus={createConexus(history)} />)
}

function apps(...names: ProjectSummary[]) {
  return () =>
    HttpResponse.json(
      listCompanyApps.success.body.parse({
        apps: names.map((one) => ({
          projectId: one.id,
          projectName: one.name,
          address: ADDRESS,
        })),
      }),
    )
}

async function mine() {
  return within(await screen.findByRole('region', { name: 'Seus apps' }))
}

test('o membro: o Início mostra "Seus apps", cada app da lista dele no seu endereço, e não os Projetos', async () => {
  open('member', apps(PEDIDOS, ESTOQUE))
  const block = await mine()
  const links = await block.findAllByRole('link')
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Pedidos', `https://${ADDRESS}/`],
    ['Estoque', `https://${ADDRESS}/`],
  ])
  expect(screen.queryByRole('region', { name: 'Projetos' })).toBeNull()
})

test('o membro em nenhuma lista: a frase de quem põe', async () => {
  open('member', apps())
  const block = await mine()
  expect(
    await block.findByText('Nenhum app ainda. Peça a quem constrói para pôr você na lista do app.'),
  ).toBeTruthy()
})

test('o membro, com os apps ainda por chegar: o esqueleto, sem frase', async () => {
  open('member', async () => {
    await delay('infinite')
    return HttpResponse.json({ apps: [] })
  })
  const region = await screen.findByRole('region', { name: 'Seus apps' })
  expect(region.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  expect(region.textContent).toBe('Seus apps')
})

test('o membro, com a leitura recusada: a frase do código', async () => {
  open('member', () => refusal('DATABASE_UNAVAILABLE'))
  const block = await mine()
  expect(await block.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})

for (const role of ['developer', 'owner']) {
  test(`quem constrói (${role}): o Início segue com os Projetos, sem "Seus apps"`, async () => {
    open(role)
    const projects = within(await screen.findByRole('region', { name: 'Projetos' }))
    expect(await projects.findByRole('link', { name: /Pedidos/ })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Seus apps' })).toBeNull()
  })
}
