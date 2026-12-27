import { TreatedTables } from '@conexus/contracts'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { catalogOf } from '../test-catalog.ts'
import { LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER, treatedTable } from '../test-hub.tsx'

const server = hubServer()

const OPEN = { outcome: 'RUNNING', endedAt: undefined, read: undefined, written: undefined }
const TABLE = lakeTable()

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => vi.useRealTimers())

async function tick() {
  await vi.advanceTimersByTimeAsync(5_100)
}

test('Dados: a rodada aberta é seguida e a lista passa a Em dia · há quando o Hub a fecha', async () => {
  const held = { tables: [lakeTable({ lastRun: lakeRun(OPEN) })] }
  openData(server, held, SANKHYA_FOLDER)
  expect(await screen.findByText('Copiando agora')).toBeTruthy()
  held.tables = [TABLE]
  await tick()
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  expect(screen.queryByText('Copiando agora')).toBeNull()
})

test('Rodadas da tabela: a rodada aberta é seguida e a linha passa a Completa quando o Hub a fecha', async () => {
  const held = { tables: [TABLE], runs: { [TABLE.id]: [lakeRun(OPEN)] } }
  openData(server, held, `${LIST}/bronze/${TABLE.name}`)
  await screen.findByRole('tab', { name: 'Linhas' })
  const main = within(screen.getByRole('main'))
  fireEvent.click(main.getByRole('tab', { name: 'Execuções' }))
  const table = await main.findByRole('table', { name: 'Rodadas da tabela' })
  expect(within(table).getByText('Rodando…')).toBeTruthy()
  held.runs = { [TABLE.id]: [lakeRun()] }
  await tick()
  expect(await within(table).findByText('Em dia')).toBeTruthy()
  expect(within(table).queryByText('Rodando…')).toBeNull()
})

const MINUTE = 60_000

/** Dados on a Hub that counts its reads of the list, each copy's next time `inMs` from now. */
function openScheduled(inMs: number | null, path = SANKHYA_FOLDER) {
  const next = inMs === null ? null : new Date(Date.now() + inMs).toISOString()
  const held = {
    asked: 0,
    tables: [lakeTable({ next })],
    runs: { [TABLE.id]: [lakeRun()] },
    lakeAnswer: (): undefined => {
      held.asked += 1
    },
  }
  openData(server, held, path)
  return held
}

test('Dados em dia: logo depois do horário da cópia a lista é lida de novo e mostra a rodada do relógio', async () => {
  const held = openScheduled(10 * MINUTE)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  const first = held.asked
  await vi.advanceTimersByTimeAsync(9 * MINUTE)
  expect(held.asked - first).toBeLessThanOrEqual(9)
  held.tables = [lakeTable({ lastRun: lakeRun(OPEN), next: null })]
  await vi.advanceTimersByTimeAsync(MINUTE + 6_000)
  expect(await screen.findByText('Copiando agora')).toBeTruthy()
})

test('Dados em dia: sem horário marcado, a página lê de novo uma vez por minuto e vê o que começou', async () => {
  const held = openScheduled(null)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  const first = held.asked
  await vi.advanceTimersByTimeAsync(10 * MINUTE)
  expect(held.asked - first).toBeGreaterThanOrEqual(9)
  expect(held.asked - first).toBeLessThanOrEqual(10)
  held.tables = [lakeTable({ lastRun: lakeRun(OPEN), next: null })]
  await vi.advanceTimersByTimeAsync(MINUTE)
  expect(await screen.findByText('Copiando agora')).toBeTruthy()
})

test('Dados em dia numa aba escondida: o horário passa e nada é perguntado', async () => {
  const held = openScheduled(MINUTE)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  const first = held.asked
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await vi.advanceTimersByTimeAsync(30 * MINUTE)
  expect(held.asked).toBe(first)
  hidden.mockRestore()
})

test('Dados esquecida: um horário que passou sem rodada é perguntado de perto por 2 minutos e depois uma vez por minuto', async () => {
  const held = openScheduled(MINUTE)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  const first = held.asked
  await vi.advanceTimersByTimeAsync(4 * MINUTE)
  const late = held.asked
  expect(late - first).toBeGreaterThan(1)
  expect(late - first).toBeLessThanOrEqual(30)
  await vi.advanceTimersByTimeAsync(10 * MINUTE)
  expect(held.asked - late).toBeLessThanOrEqual(10)
})

test('Rodadas da tabela em dia: a rodada que a lista de Dados vê aparece na aba', async () => {
  const held = openScheduled(MINUTE, `${LIST}/bronze/${TABLE.name}`)
  await screen.findByRole('tab', { name: 'Linhas' })
  const main = within(screen.getByRole('main'))
  fireEvent.click(main.getByRole('tab', { name: 'Execuções' }))
  const table = await main.findByRole('table', { name: 'Rodadas da tabela' })
  held.tables = [lakeTable({ lastRun: lakeRun(OPEN), next: null })]
  held.runs = { [TABLE.id]: [lakeRun(OPEN)] }
  await vi.advanceTimersByTimeAsync(MINUTE + 11_000)
  expect(await within(table).findByText('Rodando…')).toBeTruthy()
})

const SILVER_ID = '44444444-4444-4444-8444-444444444444'
const RUN_OPEN = { state: 'RUNNING', since: '2026-11-02T13:00:00.000Z', stopping: false }
const RUN_DONE = { state: 'DONE', at: '2026-11-02T13:05:00.000Z' }

function treatedWith(run: object, lastRun: object | null) {
  return TreatedTables.parse({
    lake: 'CURRENT',
    lastRun: run,
    tables: [treatedTable('silver', SILVER_ID, lastRun)],
  })
}

const BUILT_NOW = { status: 'BUILT', rows: 118402, at: '2026-11-02T13:05:00.000Z' }

test('Prata: com o tratamento rodando, o frescor e as linhas são lidos de novo', async () => {
  const held = { treated: treatedWith(RUN_OPEN, null) }
  openData(server, held, `${LIST}/catalog?layer=silver&folder=sankhya`)
  expect(await screen.findByText('Ainda não tratada')).toBeTruthy()
  held.treated = treatedWith(RUN_OPEN, BUILT_NOW)
  await tick()
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  expect(screen.getAllByText('118.402')).not.toHaveLength(0)
})

test('Prata parada: o que um tratamento iniciado depois escreveu aparece em até um minuto', async () => {
  const held = { treated: treatedWith(RUN_DONE, BUILT_NOW) }
  openData(server, held, `${LIST}/catalog?layer=silver&folder=sankhya`)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  held.treated = treatedWith(RUN_DONE, { ...BUILT_NOW, rows: 200_000 })
  await vi.advanceTimersByTimeAsync(MINUTE + 1_000)
  expect(await screen.findAllByText('200.000')).not.toHaveLength(0)
})

test('Visão geral: quando o tratamento termina, o cartão da Prata chega ao estado final', async () => {
  // The catalog answers the final state only once the run's end was read, as a run that closes between two reads.
  const held = { treated: treatedWith(RUN_OPEN, null), ended: false, sawEnd: false }
  openData(
    server,
    {
      get treated() {
        return held.treated
      },
      treatedAnswer: () => {
        if (held.ended) held.sawEnd = true
        return HttpResponse.json(held.treated)
      },
      lakeAnswer: () =>
        HttpResponse.json(
          catalogOf({ treated: treatedWith(RUN_DONE, held.sawEnd ? BUILT_NOW : null) }),
        ),
    },
    LIST,
  )
  await screen.findByRole('heading', { name: 'Prata' })
  const card = within(screen.getByRole('link', { name: /^Prata\b/ }))
  expect(card.getByText('Ainda não tratada')).toBeTruthy()
  held.treated = treatedWith(RUN_DONE, BUILT_NOW)
  held.ended = true
  await tick()
  expect(await card.findByText('Todas em dia')).toBeTruthy()
})
