import { ConnectionSlug, FAILURES, ProjectSummary } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { connectionsHub, viewOf } from '../../../features/connectors/test-hub.tsx'
import { connectionOf } from '../../../features/connectors/utils/test-fixtures.ts'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { companyRead, hubServer, PEDIDOS, projectsRead } from '../../../platform/test-hub.tsx'

// A company by its nickname, a Projeto by its name, a connection by its slug, and every address
// from before still opening (#2136, U6).
const server = hubServer()

const HOUSE = `/${COMPANY.nickname}`
const BY_ID = `/companies/${COMPANY.id}`
const SEM_NOME = ProjectSummary.parse({ ...PEDIDOS, id: 's'.repeat(32), addressName: null })

function open(path: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

/** The paths the page asks the Hub for, from now on. */
function asked(): string[] {
  const paths: string[] = []
  server.events.on('request:start', ({ request }) => paths.push(new URL(request.url).pathname))
  return paths
}

function withProjects(projects = [PEDIDOS, SEM_NOME]) {
  server.use(...projectsRead({ projects, databaseReady: true, mayDelete: false }))
}

test.each([
  ['a casa', BY_ID, HOUSE],
  [
    'uma página, com a busca',
    `${BY_ID}/projects/pedidos?view=phone`,
    `${HOUSE}/projects/pedidos?view=phone`,
  ],
  [
    'um Projeto pelo id',
    `${BY_ID}/projects/${PEDIDOS.id}/about`,
    `${HOUSE}/projects/pedidos/about`,
  ],
])('o endereço antigo de %s leva ao endereço pelo apelido', async (_name, path, arrival) => {
  withProjects()
  const router = open(path)
  await waitFor(() => expect(router.state.location.href).toBe(arrival))
  await waitFor(() => expect(router.state.status).toBe('idle'))
  expect(router.history.length).toBe(1)
})

test('o endereço antigo de um passo da primeira entrada leva ao passo pelo id', async () => {
  withProjects()
  const router = open(`${BY_ID}/welcome/model-account`)
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/welcome/${COMPANY.id}/model-account`),
  )
})

test('a empresa ainda sem apelido abre pela primeira entrada', async () => {
  withProjects()
  server.use(...companyRead({ role: 'owner', nickname: null }))
  const router = open(BY_ID)
  await waitFor(() => expect(router.state.location.pathname).toBe(`/welcome/${COMPANY.id}/company`))
})

test('um apelido que não é de nenhuma empresa não é uma página', async () => {
  withProjects()
  const paths = asked()
  open('/outra-empresa/projects')
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  // The first word is read as a nickname, and the Hub has no company by it.
  expect(paths).toContain('/api/companies/by-nickname/outra-empresa')
})

test('o Projeto abre pelo nome e fica nele', async () => {
  withProjects()
  const router = open(`${HOUSE}/projects/pedidos`)
  expect(await screen.findAllByRole('heading', { name: 'Pedidos' })).not.toHaveLength(0)
  expect(router.state.location.pathname).toBe(`${HOUSE}/projects/pedidos`)
})

test('o Projeto sem nome de endereço abre pelo id e fica nele', async () => {
  withProjects()
  const router = open(`${HOUSE}/projects/${SEM_NOME.id}`)
  expect(await screen.findAllByRole('heading', { name: 'Pedidos' })).not.toHaveLength(0)
  expect(router.state.location.pathname).toBe(`${HOUSE}/projects/${SEM_NOME.id}`)
})

test('um nome que não é de nenhum Projeto não é uma página', async () => {
  withProjects()
  const paths = asked()
  open(`${HOUSE}/projects/compras`)
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  // The company opened by its nickname, and the Hub has no Projeto by the name.
  expect(paths).toContain(`/api/companies/${COMPANY.id}/projects/by-name/compras`)
})

test('a ligação abre pelo nome primeiro, mesmo um nome com a forma de um id', async () => {
  const other = connectionOf({ name: 'Financeiro' })
  // Linked while the Hub ran an image without slugs: its random slug is another connection's id.
  const shaped = connectionOf({ name: 'Comercial', slug: ConnectionSlug.parse(other.id) })
  server.use(...connectionsHub(viewOf({ connections: [other, shaped] })).handlers)
  const router = open(`${HOUSE}/integrations/${other.id}`)
  expect(await screen.findByRole('heading', { name: 'Comercial' })).toBeTruthy()
  expect(router.state.location.pathname).toBe(`${HOUSE}/data/sources/${other.id}`)
})

test('o endereço antigo de uma ligação, pelo id, leva ao seu nome', async () => {
  const connection = connectionOf({ name: 'Financeiro' })
  server.use(...connectionsHub(viewOf({ connections: [connection] })).handlers)
  const router = open(`${BY_ID}/integrations/${connection.id}`)
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`${HOUSE}/data/sources/${connection.slug}`),
  )
  expect(await screen.findByRole('heading', { name: 'Financeiro' })).toBeTruthy()
})

test('um nome que não é de nenhuma ligação diz que ela não existe', async () => {
  server.use(...connectionsHub(viewOf()).handlers)
  open(`${HOUSE}/integrations/nenhuma`)
  expect(await screen.findByText(FAILURES.CONNECTION_NOT_FOUND.phrase)).toBeTruthy()
})
