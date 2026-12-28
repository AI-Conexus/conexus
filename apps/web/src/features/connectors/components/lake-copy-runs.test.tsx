import { LakeCopyRun } from '@conexus/contracts'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, assert, beforeEach, expect, test, vi } from 'vitest'
import { i18n } from '../../../lib/i18n.ts'
import { hubServer } from '../../../lib/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../test-hub.tsx'
import { MATRIZ } from '../test-lake.tsx'
import { copiedLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => vi.useRealTimers())

function at(hours: number, minutes: number, day = 6) {
  return new Date(2026, 11, day, hours, minutes).toISOString()
}

type Line = [
  label: string,
  state: string | null,
  read: number | null,
  startedAt?: string,
  endedAt?: string,
]

function lines(...tables: Line[]) {
  return tables.map(([label, state, read, startedAt = null, endedAt = null], index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`,
    name: `sankhya__t${index}`,
    label: { 'pt-BR': label, en: label },
    state,
    read,
    startedAt,
    endedAt,
    totals: null,
  }))
}

function ended(id: string, day: number, fields: object, tables: object[] | null) {
  return LakeCopyRun.parse({
    run: {
      id: `00000000-0000-4000-8000-0000000000${id}`,
      startedAt: at(14, 0, day),
      endedAt: at(14, 18, day),
      whole: false,
      attempt: 1,
      retryAt: null,
      outcome: 'COMPLETE',
      read: 0,
      written: 0,
      machine: null,
      stoppedBy: null,
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      hiddenTable: false,
      changedColumn: null,
      system: null,
      ...fields,
    },
    tables,
  })
}

function open(tables: object[]) {
  return LakeCopyRun.parse({
    run: {
      id: '00000000-0000-4000-8000-0000000000f1',
      startedAt: new Date(Date.now() - 370_000).toISOString(),
      whole: false,
      attempt: 1,
      outcome: 'RUNNING',
      stopping: false,
      progress: null,
    },
    tables,
  })
}

/** The connection's page with the tab "Execuções" open on the Hub that holds `held`. */
async function openRuns(held: { rounds: LakeCopyRun[] }) {
  const view = viewOf({ connections: [MATRIZ], lake: copiedLake(['TGFCAB']) })
  server.use(
    ...connectionsHub(view).handlers,
    http.get('*/api/companies/:companyId/connections/:connectionId/lake-copy/runs', () =>
      HttpResponse.json(held.rounds),
    ),
  )
  mount(pageOf(MATRIZ))
  fireEvent.click(await screen.findByRole('tab', { name: /^Execuções/ }))
}

function cellsOf(table: HTMLElement) {
  return within(table)
    .getAllByRole('row')
    .map((row) =>
      within(row)
        .queryAllByRole('cell')
        .map((cell) => cell.textContent),
    )
    .filter((cells) => cells.length > 0)
}

function roundButton(day: number) {
  return screen.getByRole('button', { name: `0${day}/12 14:00` })
}

function tablesOf(day: number) {
  fireEvent.click(roundButton(day))
  return screen.getByRole('table', { name: `Tabelas da execução de 0${day}/12 14:00` })
}

test('a aba lista as rodadas, a mais nova primeiro, com a aberta já aberta e relida a cada 5 s', async () => {
  const started = at(14, 3)
  const held = {
    rounds: [
      open(
        lines(
          ['Parceiros', 'COPIED', 48210, at(14, 1), at(14, 3)],
          ['Notas e pedidos', 'COPYING', 30000, started],
          ['Itens das notas', 'QUEUED', null],
        ),
      ),
      ended('a1', 5, { read: 2911870 }, lines(['Parceiros', 'COPIED', 2911870])),
    ],
  }
  await openRuns(held)
  const list = await screen.findByRole('table', { name: 'Execuções da cópia' })
  expect(within(list).getAllByRole('button')[1]?.textContent).toBe('05/12 14:00')
  const [round] = cellsOf(list)
  expect(round?.slice(1)).toEqual([expect.stringMatching(/^6 min 1\d s$/), '78.210', 'Rodando…'])
  const [tables, ...others] = within(list).getAllByRole('table')
  assert(tables !== undefined && others.length === 0, 'only the open round is open')
  const [first, second, third] = cellsOf(tables)
  expect(first).toEqual(['Parceiros', '14:01', '14:03', '2 min', '48.210', 'Copiada'])
  expect(second?.slice(0, 3)).toEqual(['Notas e pedidos', '14:03', '—'])
  expect(second?.slice(4)).toEqual(['30.000', 'Copiando'])
  expect(third).toEqual(['Itens das notas', '—', '—', '—', '—', 'Na fila'])

  held.rounds = [open(lines(['Parceiros', 'UPDATING', 48210]))]
  await vi.advanceTimersByTimeAsync(5_100)
  expect(await screen.findByText('Atualizando o lake')).toBeTruthy()
})

test('a rodada fechada abre com as tabelas: a que falhou com a frase, parou no meio, não chegou', async () => {
  await openRuns({
    rounds: [
      ended(
        'b1',
        6,
        { outcome: 'ERROR', failedTable: 'sankhya__t1', read: 73114 },
        lines(
          ['Parceiros', 'COPIED', 48210, at(14, 1, 6), at(14, 3, 6)],
          ['Notas e pedidos', 'FAILED', 24904, at(14, 3, 6)],
          ['Itens das notas', 'NOT_REACHED', null],
          ['Financeiro', 'STOPPED', 5, at(14, 4, 6)],
        ),
      ),
    ],
  })
  await screen.findByRole('table', { name: 'Execuções da cópia' })
  expect(screen.queryByText('Parceiros')).toBeNull()
  const [parceiros, notas, itens, financeiro] = cellsOf(tablesOf(6))
  expect(parceiros?.at(-1)).toBe('Copiada')
  expect(notas).toEqual([
    'Notas e pedidosSankhya não respondeu. A próxima execução tenta de novo.',
    '14:03',
    '—',
    '—',
    '24.904',
    'Com erro',
  ])
  expect(itens).toEqual(['Itens das notas', '—', '—', '—', '—', 'Não chegou'])
  expect(financeiro?.at(-1)).toBe('Parou no meio')
  expect(screen.getAllByText(/Sankhya não respondeu/)).toHaveLength(1)
})

test('a rodada sem horas diz —, a fechada sem resultado diz que não há placar e a sem tabelas suas, que não há', async () => {
  await openRuns({
    rounds: [
      ended('c1', 4, { outcome: 'ERROR', code: 'COPY_TASK_LOST' }, null),
      ended('c2', 3, {}, lines(['Parceiros', null, 3])),
      ended('c3', 2, {}, []),
    ],
  })
  await screen.findByRole('table', { name: 'Execuções da cópia' })
  fireEvent.click(roundButton(4))
  expect(screen.getByText('A execução fechou sem o placar das tabelas.')).toBeTruthy()
  expect(screen.getByText(/^A cópia parou antes de terminar/)).toBeTruthy()
  expect(cellsOf(tablesOf(3))).toEqual([['Parceiros', '—', '—', '—', '3', '—']])
  fireEvent.click(roundButton(2))
  expect(screen.getByText('Nenhuma tabela que você lê estava nesta execução.')).toBeTruthy()
  const unread = cellsOf(screen.getByRole('table', { name: 'Execuções da cópia' })).find((cells) =>
    cells[0]?.startsWith('02/12'),
  )
  expect(unread?.[2]).toBe('—')
})

test('a rodada que parou numa tabela que a pessoa não lê diz acima das tabelas que parou em outra, sem o nome', async () => {
  await openRuns({
    rounds: [
      ended(
        'e1',
        6,
        { outcome: 'ERROR', code: 'COPY_SOURCE_REFUSED', hiddenTable: true, read: 7 },
        lines(['Notas e pedidos', 'COPIED', 7]),
      ),
    ],
  })
  await screen.findByRole('table', { name: 'Execuções da cópia' })
  expect(cellsOf(tablesOf(6))[0]?.[0]).toBe('Notas e pedidos')
  expect(screen.getByText('Parou em outra tabela. Sankhya recusou a leitura.')).toBeTruthy()
})

test('na rodada aberta, o tempo da tabela que falhou não continua contando', async () => {
  await openRuns({ rounds: [open(lines(['Parceiros', 'FAILED', 5, at(14, 1)]))] })
  const list = await screen.findByRole('table', { name: 'Execuções da cópia' })
  expect(cellsOf(within(list).getByRole('table'))).toEqual([
    ['Parceiros', '14:01', '—', '—', '5', 'Com erro'],
  ])
})

test('sem rodada a aba diz que a cópia ainda não rodou', async () => {
  await openRuns({ rounds: [] })
  expect(await screen.findByText('Esta cópia ainda não rodou.')).toBeTruthy()
})

test('no celular, cada linha diz o tempo e as linhas que tem, no singular quando é uma', async () => {
  const phone = vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: true,
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  await openRuns({
    rounds: [
      ended(
        'd1',
        6,
        { read: 1 },
        lines(
          ['Parceiros', 'COPIED', 1, at(14, 1), at(14, 3)],
          ['Itens das notas', 'NOT_REACHED', null],
        ),
      ),
    ],
  })
  await screen.findByRole('table', { name: 'Execuções da cópia' })
  expect(cellsOf(tablesOf(6))).toEqual([
    ['Parceiros2 min · 1 linha', 'Copiada'],
    ['Itens das notas', 'Não chegou'],
  ])
  phone.mockRestore()
})

test('a rodada que é nova tentativa diz qual, sob a hora dela; a primeira não diz nada', async () => {
  await openRuns({
    rounds: [ended('e2', 8, { attempt: 2 }, []), ended('e1', 7, {}, [])],
  })
  await screen.findByRole('table', { name: 'Execuções da cópia' })
  expect(screen.getAllByText(/tentativa/).map((line) => line.textContent)).toEqual([
    'tentativa\u00a02\u00a0de\u00a03',
  ])
  expect(roundButton(8).parentElement?.textContent).toContain('tentativa\u00a02\u00a0de\u00a03')
})

test('os totais da leitura inteira: entre as duas contagens é neutro, fora delas avisa, e sem totais não há linha', async () => {
  const tables = lines(
    ['Notas e pedidos', 'COPIED', 185203],
    ['Itens', 'COPIED', 402115],
    ['Financeiro', 'COPIED', 90380],
    ['Parceiros', 'COPIED', 48210],
  )
  const totals = [
    { before: 185203, after: 185203, lake: 185203 },
    { before: 402118, after: 402110, lake: 402115 },
    { before: 90412, after: 90412, lake: 90380 },
    null,
  ]
  const round = ended(
    'a1',
    5,
    { whole: true },
    tables.map((table, at) => ({ ...table, totals: totals[at] })),
  )
  await openRuns({ rounds: [round] })
  await screen.findByRole('table', { name: 'Execuções da cópia' })
  const [equal, moving, outside, none] = cellsOf(tablesOf(5)).map((cells) => cells[0])
  expect(equal).toBe('Notas e pedidosNo Sankhya 185.203, no lake 185.203')
  expect(moving).toBe('ItensNo Sankhya, de 402.110 a 402.118 durante a leitura; no lake, 402.115')
  expect(outside).toBe(
    'FinanceiroNo Sankhya 90.412, no lake 90.380. Pode ser movimento durante a leitura. Se a próxima leitura inteira repetir, há linhas que não estão vindo.',
  )
  expect(none).toBe('Parceiros')
  const warned = screen.getByText(/Pode ser movimento/)
  expect(warned.className).toContain('text-warning-text')
  expect(screen.getByText(/de 402\.110 a/).className).not.toContain('warning')
})

test.each([
  ['pt-BR', 'A cópia para o lake ainda não serve a este Sankhya. Veja a aba Tabelas.'],
  ['en', 'The lake copy does not serve this Sankhya yet. See the Tables tab.'],
])(
  'a rodada que fechou porque a cópia não lê a fonte diz isso (%s)',
  async (language, sentence) => {
    await openRuns({
      rounds: [ended('c1', 6, { outcome: 'ERROR', code: 'COPY_SOURCE_NOT_SERVED' }, [])],
    })
    await screen.findByRole('table', { name: 'Execuções da cópia' })
    await i18n.changeLanguage(language)
    fireEvent.click(roundButton(6))
    expect(await screen.findByText(sentence)).toBeTruthy()
    await i18n.changeLanguage('pt-BR')
  },
)
