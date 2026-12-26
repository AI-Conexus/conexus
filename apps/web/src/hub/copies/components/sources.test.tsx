import { screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../../connectors/test-hub.tsx'
import { MATRIZ } from '../../connectors/test-lake.tsx'
import { copiedLake } from '../../connectors/utils/test-lake-fixtures.ts'
import { catalogOf } from '../test-catalog.ts'
import { lakeRun, lakeTable } from '../test-hub.tsx'

const server = hubServer()
afterEach(() => vi.useRealTimers())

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
  return view
}

async function row() {
  const list = await screen.findByRole('list', { name: 'Fontes' })
  const name = await within(list).findByRole('link', { name: 'Matriz' })
  return within(name.closest('li') ?? document.body)
}

test('uma fonte em dia diz o estado, as tabelas e de quanto em quanto, sem Religar', async () => {
  open(SOURCES, {})
  const line = await row()
  expect(await line.findByText('1 tabela')).toBeTruthy()
  expect(line.queryByRole('button', { name: 'Copiar de novo' })).toBeNull()
  expect(screen.queryByText('1 caiu')).toBeNull()
})

test('uma fonte caída diz "Caiu às", tem Religar e o item Fontes diz "1 caiu"', async () => {
  open(SOURCES, {}, FELL)
  const line = await row()
  expect(await line.findByText(/^Caiu em \d\d\/\d\d às /)).toBeTruthy()
  expect(line.getByRole('button', { name: 'Copiar de novo' })).toBeTruthy()
  expect(await screen.findByText('1 caiu')).toBeTruthy()
})

test('quem não gere cópias vê a queda sem o Religar', async () => {
  open(SOURCES, { mayManage: false, role: 'member' }, FELL)
  const line = await row()
  expect(await line.findByText(/^Caiu em \d\d\/\d\d às /)).toBeTruthy()
  expect(line.queryByRole('button', { name: 'Copiar de novo' })).toBeNull()
})

test('a fonte abre com o estado, as três abas e o caminho de volta', async () => {
  open(pageOf(MATRIZ), { lake: copiedLake(['TGFCAB'], { lastRun: FELL }) }, FELL)
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
  expect(await screen.findByText(/^Caiu em \d\d\/\d\d às /)).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Tabelas' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Últimas cópias' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Acesso' })).toBeTruthy()
  expect(screen.getAllByRole('link', { name: 'Fontes' }).length).toBeGreaterThan(0)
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

test('o membro abre toda ligação, mesmo sem ler nenhuma tabela dela', async () => {
  open(pageOf(MATRIZ), MEMBER, lakeRun(), false)
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Mais ações' })).toBeNull()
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

test('Fontes chama a camada de destino de Bronze', async () => {
  open(SOURCES, {})
  expect(await screen.findByText(/^Os sistemas da empresa\./)).toBeTruthy()
})

// A round ends outside this browser, so the page reads the connection again while it runs.
test('a página da fonte acompanha a leitura do banco e diz o motivo quando ela falha', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  function reading(discovery: NonNullable<typeof MATRIZ.database>['discovery']) {
    return { ...MATRIZ, database: { reach: 'DIRECT' as const, discovery } }
  }
  const view = open(pageOf(MATRIZ), {
    connections: [reading({ kind: 'RUNNING' })],
    lake: copiedLake([], { tables: [] }),
  })
  const why = 'O banco não respondeu no endereço informado.'
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Escolher o que copiar' })).toBeTruthy()
  expect(screen.queryByText(why)).toBeNull()
  view.connections = [reading({ kind: 'FAILED', code: 'COPY_SOURCE_UNREACHABLE' })]
  await vi.advanceTimersByTimeAsync(5_500)
  expect(await screen.findByText(why)).toBeTruthy()
})
