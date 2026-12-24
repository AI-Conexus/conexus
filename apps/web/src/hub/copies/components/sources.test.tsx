import { screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, sourceOf, viewOf } from '../../connectors/test-hub.tsx'
import { MATRIZ } from '../../connectors/test-lake.tsx'
import { copiedLake } from '../../connectors/utils/test-lake-fixtures.ts'
import { catalogOf } from '../test-catalog.ts'
import { lakeRun, lakeTable } from '../test-hub.tsx'

const server = hubServer()

const FELL = lakeRun({
  outcome: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  failedTable: null,
  system: null,
})
const SOURCES = `/${COMPANY.nickname}/data/sources`

const TABLE_OF = { id: MATRIZ.id, name: MATRIZ.name, connector: MATRIZ.connector }

function open(path: string, fields: Partial<View>, lastRun = lakeRun(), readable = true) {
  const view = viewOf({ connections: [MATRIZ], ...fields })
  const tables = readable ? [lakeTable({ connection: TABLE_OF, lastRun })] : []
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json(tables)),
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json(catalogOf({ tables })),
    ),
    ...connectionsHub(view).handlers,
  )
  mount(path)
}

async function row() {
  const table = await screen.findByRole('table', { name: 'Fontes' })
  return within(await within(table).findByRole('row', { name: /Matriz/ }))
}

test('uma fonte em dia diz o estado, as tabelas e de quanto em quanto, sem Religar', async () => {
  open(SOURCES, {})
  const line = await row()
  expect(await line.findByText('1 tabela')).toBeTruthy()
  expect(line.queryByRole('button', { name: 'Religar' })).toBeNull()
  expect(screen.queryByText('1 caiu')).toBeNull()
})

test('uma fonte caída diz "Caiu às", tem Religar e o item Fontes diz "1 caiu"', async () => {
  open(SOURCES, {}, FELL)
  const line = await row()
  expect(await line.findByText(/^Caiu às /)).toBeTruthy()
  expect(line.getByRole('button', { name: 'Religar' })).toBeTruthy()
  expect(await screen.findByText('1 caiu')).toBeTruthy()
})

test('quem não gere cópias vê a queda sem o Religar', async () => {
  open(SOURCES, { mayManage: false, role: 'member' }, FELL)
  const line = await row()
  expect(await line.findByText(/^Caiu às /)).toBeTruthy()
  expect(line.queryByRole('button', { name: 'Religar' })).toBeNull()
})

test('a fonte abre com o estado, as duas abas e o caminho para Integrações', async () => {
  open(sourceOf(MATRIZ), { lake: copiedLake(['TGFCAB'], { lastRun: FELL }) })
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
  expect(await screen.findByText(/^Caiu às /)).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Tabelas' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Últimas cópias' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Abrir em Integrações' })).toBeTruthy()
})

test('o endereço de uma ligação que a pessoa não acha diz isso e leva de volta a Fontes', async () => {
  open(`${SOURCES}/nao-existe`, {})
  expect(await screen.findByText('Essa integração foi desligada.')).toBeTruthy()
  expect(screen.queryByRole('tab', { name: 'Tabelas' })).toBeNull()
})

const MEMBER = { mayManage: false, role: 'member' } as const

test('quem não lê nenhuma tabela da ligação não vê a fonte na lista', async () => {
  open(SOURCES, MEMBER, lakeRun(), false)
  expect(await screen.findByText('Nenhum sistema ligado copia dados ainda.')).toBeTruthy()
  expect(screen.queryByText('Matriz')).toBeNull()
})

test('quem não lê nenhuma tabela da ligação não acha a página da fonte', async () => {
  open(sourceOf(MATRIZ), MEMBER, lakeRun(), false)
  expect(await screen.findByText('Não encontramos o que você procurou.')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Matriz' })).toBeNull()
})

test('o membro que lê uma tabela da ligação abre a fonte', async () => {
  open(sourceOf(MATRIZ), MEMBER)
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
})

test('a falha ao ler as tabelas copiadas é dita, com tentar de novo', async () => {
  const view = viewOf({ connections: [MATRIZ] })
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json({}, { status: 500 }),
    ),
    ...connectionsHub(view).handlers,
  )
  mount(SOURCES)
  expect(await screen.findByText('Não deu para ler as fontes.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})
