import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER } from '../test-hub.tsx'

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
  await screen.findByRole('heading', { name: TABLE.label['pt-BR'] })
  const main = within(screen.getByRole('main'))
  fireEvent.click(main.getByRole('tab', { name: 'Rodadas' }))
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
  expect(held.asked).toBe(first)
  held.tables = [lakeTable({ lastRun: lakeRun(OPEN), next: null })]
  await vi.advanceTimersByTimeAsync(MINUTE + 6_000)
  expect(await screen.findByText('Copiando agora')).toBeTruthy()
})

test('Dados em dia: a cópia manual não faz a página perguntar nada', async () => {
  const held = openScheduled(null)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  const first = held.asked
  await vi.advanceTimersByTimeAsync(60 * MINUTE)
  expect(held.asked).toBe(first)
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

test('Dados esquecida: um horário que passou sem rodada é perguntado por 2 minutos e depois não mais', async () => {
  const held = openScheduled(MINUTE)
  expect(await screen.findByText(/^Em dia · há /)).toBeTruthy()
  const first = held.asked
  await vi.advanceTimersByTimeAsync(4 * MINUTE)
  const late = held.asked
  expect(late - first).toBeGreaterThan(1)
  expect(late - first).toBeLessThanOrEqual(25)
  await vi.advanceTimersByTimeAsync(60 * MINUTE)
  expect(held.asked).toBe(late)
})

test('Rodadas da tabela em dia: a rodada que a lista de Dados vê aparece na aba', async () => {
  const held = openScheduled(MINUTE, `${LIST}/bronze/${TABLE.name}`)
  await screen.findByRole('heading', { name: TABLE.label['pt-BR'] })
  const main = within(screen.getByRole('main'))
  fireEvent.click(main.getByRole('tab', { name: 'Rodadas' }))
  const table = await main.findByRole('table', { name: 'Rodadas da tabela' })
  held.tables = [lakeTable({ lastRun: lakeRun(OPEN), next: null })]
  held.runs = { [TABLE.id]: [lakeRun(OPEN)] }
  await vi.advanceTimersByTimeAsync(MINUTE + 11_000)
  expect(await within(table).findByText('Rodando…')).toBeTruthy()
})
