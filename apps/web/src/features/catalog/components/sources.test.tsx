import type { DataRun } from '@conexus/contracts'
import { PersonId, DataRun as Run } from '@conexus/contracts'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../../connectors/test-hub.tsx'
import { MATRIZ } from '../../connectors/test-lake.tsx'
import { copiedLake } from '../../connectors/utils/test-lake-fixtures.ts'
import { FELL as CRASHED, dayOfRuns, ran } from '../../runs/test-runs.ts'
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

/** What a source's page reads beyond the connections: today's runs and who read its data. */
const today: { runs: DataRun[]; readers: object[]; asked: number } = {
  runs: [],
  readers: [],
  asked: 0,
}
afterEach(() => Object.assign(today, { runs: [], readers: [], asked: 0 }))

/** A copy of the Matriz at an hour of today, São Paulo's `hour - 3`. */
function copyAt(hour: string, fields: Record<string, unknown> = {}): DataRun {
  const run = ran({ startedAt: `2026-11-02T${hour}:00:00.000Z`, ...fields })
  if (run.kind !== 'copy') throw new Error('not a copy')
  return Run.parse({ ...run, connection: { ...run.connection, id: MATRIZ.id } })
}

function open(
  path: string,
  fields: Partial<View>,
  lastRun = lakeRun(),
  readable = true,
  tables = readable ? [lakeTable({ connection: TABLE_OF, lastRun })] : [],
) {
  const view = viewOf({ connections: [MATRIZ], ...fields })
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () =>
      HttpResponse.json(dayOfRuns(today.runs)),
    ),
    http.get(`*/api/companies/${COMPANY.id}/connections/:connectionId/lake-copy/runs`, () =>
      HttpResponse.json([{ run: lastRun, tables: null }]),
    ),
    http.get(`*/api/companies/${COMPANY.id}/connections/:connectionId/readers`, () => {
      today.asked += 1
      return HttpResponse.json(today.readers)
    }),
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json(tables)),
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json(catalogOf({ tables })),
    ),
    ...connectionsHub(view).handlers,
  )
  mount(path)
  return view
}

/** The nearest element around another that matches `selector`. */
function around(element: HTMLElement, selector: string): HTMLElement {
  const found = element.closest<HTMLElement>(selector)
  if (found === null) throw new Error(`no ${selector} around it`)
  return found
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
  expect(await line.findByText(/^Caiu em \d\d\/\d\d às /)).toBeTruthy()
  expect(await screen.findByText('1 caiu')).toBeTruthy()
})

test('a página da fonte diz a queda de uma tabela, mesmo com a última rodada da ligação completa', async () => {
  const lake = copiedLake(['TGFCAB', 'TGFPAR'], { lastRun: NEW_TABLE_ROUND })
  const tables = lake.tables.map((table) =>
    table.source === 'TGFCAB' && table.copy.kind === 'MARKED'
      ? { ...table, copy: { ...table.copy, lastRun: FELL } }
      : table,
  )
  open(pageOf(MATRIZ), { lake: { ...lake, tables } })
  expect(
    await screen.findByText(/^Caiu em \d\d\/\d\d às /, { selector: '[data-slot="badge"]' }),
  ).toBeTruthy()
})

test('quem não gere cópias vê a queda sem o Religar', async () => {
  open(SOURCES, { mayManage: false, role: 'member' }, FELL)
  const line = await row()
  expect(await line.findByText(/^Caiu em \d\d\/\d\d às /)).toBeTruthy()
  expect(line.getByRole('button', { name: 'Copiar de novo' }).hasAttribute('disabled')).toBe(true)
  expect(line.getByText('Só quem gerencia as cópias muda o que se copia.')).toBeTruthy()
})

test('a fonte abre no dia, com o estado, as abas e o caminho de volta', async () => {
  open(pageOf(MATRIZ), { lake: copiedLake(['TGFCAB'], { lastRun: FELL }) })
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
  const header = within(around(screen.getByRole('heading', { name: 'Matriz', level: 1 }), 'div'))
  expect(await header.findByText(/^Caiu em \d\d\/\d\d às /)).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'O dia' }).getAttribute('aria-selected')).toBe('true')
  expect(await screen.findByRole('tab', { name: 'Tabelas · 1' })).toBeTruthy()
  expect(await screen.findByRole('tab', { name: 'Execuções · 1' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Acesso' })).toBeTruthy()
  expect(screen.getAllByRole('link', { name: 'Fontes' }).length).toBeGreaterThan(0)
  expect(await screen.findByText('Nada rodou hoje.')).toBeTruthy()
})

test('o dia junta as cópias seguidas numa linha, separa a queda e Abrir leva à execução', async () => {
  const newest = copyAt('12', { written: 10 })
  const before = copyAt('11', { written: 5 })
  const fall = copyAt('10', CRASHED)
  today.runs = [newest, before, fall]
  open(pageOf(MATRIZ), {})
  const day = within(await screen.findByRole('tabpanel', { name: 'O dia' }))

  const [arrived, fell, ...rest] = await day.findAllByRole('listitem')
  expect(rest).toEqual([])
  expect(arrived?.textContent).toContain('08:00–09:00')
  expect(arrived?.textContent).toContain('Chegaram 15 linhas do Sankhya')
  // A later copy brought rows: the fall is told, no longer as still stopped.
  expect(fell?.textContent).toContain('07:00')
  expect(fell?.textContent).toContain('Caiu')
  expect(fell?.textContent).not.toContain('ainda parado')
  expect(day.getByRole('link', { name: 'Abrir 07:00' }).getAttribute('href')).toContain(
    `run=${fall.kind === 'copy' ? fall.run.id : ''}`,
  )
})

test('a queda que nada cobriu diz que ainda está parado', async () => {
  today.runs = [copyAt('12', CRASHED), copyAt('11', CRASHED), copyAt('10', { written: 1 })]
  open(pageOf(MATRIZ), {})
  const day = within(await screen.findByRole('tabpanel', { name: 'O dia' }))
  const [fell, arrived] = await day.findAllByRole('listitem')
  expect(fell?.textContent).toContain('Caiu · ainda parado')
  // The arrow points at the button above, which who manages copies has.
  await waitFor(() => expect(fell?.textContent).toContain('↑'))
  // The two failures are one line, at the hour it fell.
  expect(fell?.textContent).toContain('08:00')
  expect(arrived?.textContent).toContain('Chegou 1 linha do Sankhya')
})

test('quem não gere cópias lê que ainda está parado, sem seta para um botão que não há', async () => {
  today.runs = [copyAt('12', CRASHED)]
  // A member sees the day of a source whose tables they read.
  open(pageOf(MATRIZ), { mayManage: false, role: 'member', lake: copiedLake(['TGFCAB']) })
  const day = within(await screen.findByRole('tabpanel', { name: 'O dia' }))
  const [fell] = await day.findAllByRole('listitem')
  expect(fell?.textContent).toContain('Caiu · ainda parado')
  expect(fell?.textContent).not.toContain('↑')
})

test('no dia, a queda de uma tabela ainda caída continua parada depois da rodada de uma tabela nova', async () => {
  const fall = copyAt('10', CRASHED)
  today.runs = [copyAt('12', { written: 3 }), fall]
  const lake = copiedLake(['TGFCAB'], { lastRun: NEW_TABLE_ROUND })
  const tables = lake.tables.map((table) =>
    table.copy.kind === 'MARKED' && fall.kind === 'copy'
      ? { ...table, copy: { ...table.copy, lastRun: fall.run } }
      : table,
  )
  open(pageOf(MATRIZ), { lake: { ...lake, tables } })
  const day = within(await screen.findByRole('tabpanel', { name: 'O dia' }))
  const [, fell] = await day.findAllByRole('listitem')
  await waitFor(() => expect(fell?.textContent).toContain('Caiu · ainda parado'))
})

test('a ficha diz quem ligou, para onde copia, de quanto em quanto, a última e a próxima vez', async () => {
  const connection = { ...MATRIZ, linkedBy: { id: PersonId.parse('ana'), name: 'Ana Souza' } }
  const lake = copiedLake(['TGFCAB'], { next: '2026-11-03T13:00:00.000Z' })
  open(pageOf(MATRIZ), { connections: [connection], lake })
  const facts = await screen.findByText('Ligado por')
  const card = within(around(facts, '[data-slot="card"]'))
  expect(card.getByText(/^Ana Souza, em \d\d\/\d\d$/)).toBeTruthy()
  expect(card.getByText('Bronze')).toBeTruthy()
  expect(await card.findByText('a cada 24 h')).toBeTruthy()
  expect(card.getByText('Última vez')).toBeTruthy()
  expect(card.getByText('Próxima').nextElementSibling?.textContent).toContain('03/11')
})

test('ligação recusada: a próxima é ao religar', async () => {
  const connection = { ...MATRIZ, state: 'NEEDS_REAUTH' as const }
  open(pageOf(MATRIZ), { connections: [connection], lake: copiedLake(['TGFCAB']) })
  const term = await screen.findByText('Próxima')
  expect(term.nextElementSibling?.textContent).toBe('ao religar')
})

test('dono e administrador veem quem leu nesta semana; o membro nem pergunta', async () => {
  today.readers = [
    { agent: 'APP', name: 'Pedidos' },
    { agent: 'ASSISTANT', name: null },
    { agent: 'EXPLORER', name: 'Ana Souza' },
  ]
  open(pageOf(MATRIZ), { role: 'admin' })
  const title = await screen.findByRole('heading', {
    name: 'Quem leu o que vem daqui, nesta semana',
  })
  const block = within(around(title, 'section'))
  expect((await block.findAllByRole('listitem')).map((item) => item.textContent)).toEqual([
    'App Pedidos',
    'Conexus em Conversas',
    'Ana Souza',
  ])
  cleanup()
  today.asked = 0
  open(pageOf(MATRIZ), { ...MEMBER, lake: copiedLake(['TGFCAB']) })
  expect(await screen.findByText('Ligado por')).toBeTruthy()
  await waitFor(() => expect(screen.queryByText('Nada rodou hoje.')).toBeTruthy())
  expect(screen.queryByText('Quem leu o que vem daqui, nesta semana')).toBeNull()
  expect(today.asked).toBe(0)
})

test('o endereço de uma ligação que a pessoa não acha diz isso e leva de volta a Fontes', async () => {
  open(`${SOURCES}/nao-existe`, {})
  expect(await screen.findByText('Essa integração foi desligada.')).toBeTruthy()
  expect(screen.queryByRole('tab', { name: /^Tabelas/ })).toBeNull()
})

const MEMBER = { mayManage: false, role: 'member' } as const

test('quem não lê nenhuma tabela vê a ligação na lista, sem fato nenhum da cópia', async () => {
  open(SOURCES, MEMBER, FELL, false)
  const line = await row()
  expect(line.getByText('Funcionando')).toBeTruthy()
  expect(line.queryByText(/Caiu em|tabela|linha|a cada/)).toBeNull()
})

test('o membro abre toda ligação sem as execuções nem os fatos da cópia, e as ações ficam desligadas', async () => {
  open(pageOf(MATRIZ), MEMBER, FELL, false)
  expect(await screen.findByRole('heading', { name: 'Matriz', level: 1 })).toBeTruthy()
  expect(await screen.findByText('Ligado por')).toBeTruthy()
  expect(screen.queryByRole('tab', { name: /^Execuções/ })).toBeNull()
  expect(screen.queryByText(/Caiu em|a cada|Copia para/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Testar' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button', { name: 'Mais ações' }).hasAttribute('disabled')).toBe(true)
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
  fireEvent.click(await screen.findByRole('tab', { name: /^Tabelas/ }))
  expect(await screen.findByRole('button', { name: 'Escolher o que copiar' })).toBeTruthy()
  expect(screen.queryByText(why)).toBeNull()
  view.connections = [reading({ kind: 'FAILED', code: 'COPY_SOURCE_UNREACHABLE' })]
  await vi.advanceTimersByTimeAsync(5_500)
  expect(await screen.findByText(why)).toBeTruthy()
})

test('a tabela marcada e não salva continua marcada depois de olhar outra aba', async () => {
  open(pageOf(MATRIZ), { lake: copiedLake(['TGFCAB']) })
  fireEvent.click(await screen.findByRole('tab', { name: /^Tabelas/ }))
  function panel() {
    return within(screen.getByRole('tabpanel', { name: /^Tabelas/ }))
  }
  fireEvent.click(await panel().findByRole('button', { name: /^Outras tabelas do Sankhya/ }))
  fireEvent.click(await panel().findByRole('checkbox', { name: 'Parceiros' }))
  fireEvent.click(screen.getByRole('tab', { name: 'O dia' }))
  fireEvent.click(screen.getByRole('tab', { name: /^Tabelas/ }))
  const box = panel().queryByRole('checkbox', { name: 'Parceiros' })
  expect(box?.getAttribute('aria-checked')).toBe('true')
})
