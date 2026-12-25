import { screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, sourceOf, viewOf } from '../../connectors/test-hub.tsx'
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

function open(
  path: string,
  fields: Partial<View>,
  lastRun = lakeRun(),
  readable = true,
  tables = readable ? [lakeTable({ connection: TABLE_OF, lastRun })] : [],
) {
  const view = viewOf({ connections: [MATRIZ], ...fields })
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

/** The round a save opens for a new table alone, complete and later than the one that fell. */
const NEW_TABLE_ROUND = lakeRun({
  id: '33333333-3333-4333-8333-333333333333',
  startedAt: '2026-11-02T15:00:00.000Z',
  endedAt: '2026-11-02T15:01:00.000Z',
})

test('uma tabela caída deixa a fonte caída em Fontes, mesmo com a rodada de uma tabela nova completa depois', async () => {
  open(SOURCES, {}, FELL, true, [
    lakeTable({ connection: TABLE_OF, lastRun: FELL }),
    lakeTable({
      id: '44444444-4444-4444-8444-444444444444',
      name: 'sankhya__parceiros',
      connection: TABLE_OF,
      lastRun: NEW_TABLE_ROUND,
    }),
  ])
  const line = await row()
  expect(await line.findByText(/^Caiu às /)).toBeTruthy()
  expect(await screen.findByText('1 caiu')).toBeTruthy()
})

test('a página da fonte diz a queda de uma tabela, mesmo com a última rodada da ligação completa', async () => {
  const lake = copiedLake(['TGFCAB', 'TGFPAR'], { lastRun: NEW_TABLE_ROUND })
  const tables = lake.tables.map((table) =>
    table.source === 'TGFCAB' && table.copy.kind === 'MARKED'
      ? { ...table, copy: { ...table.copy, lastRun: FELL } }
      : table,
  )
  open(sourceOf(MATRIZ), { lake: { ...lake, tables } })
  expect(await screen.findByText(/^Caiu às /, { selector: 'p span' })).toBeTruthy()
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

test('Fontes chama a camada de destino de Bronze', async () => {
  open(SOURCES, {})
  expect(await screen.findByText(/^Cada sistema ligado copia para o Bronze\./)).toBeTruthy()
})

// A round ends outside this browser, so the page reads the connection again while it runs.
test('a página da fonte acompanha a leitura do banco e diz o motivo quando ela falha', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  function reading(discovery: NonNullable<typeof MATRIZ.database>['discovery']) {
    return { ...MATRIZ, database: { reach: 'DIRECT' as const, discovery } }
  }
  const view = open(sourceOf(MATRIZ), {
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
