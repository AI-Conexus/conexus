import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment } from '../test-hub.tsx'

// Prata reads on while a run is open, so the table shows its rows without a reload.
const server = hubServer()

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => vi.useRealTimers())

/** A table at the layer's top, beside the run's buttons. */
function atTop(fields: Record<string, unknown> = {}) {
  return notas({ name: 'notas', ...fields })
}

const OPEN = { state: 'RUNNING', since: '2026-11-26T17:00:00.000Z', stopping: false } as const

test('com a rodada aberta, a lista é lida de novo a cada 5 s, e a tabela mostra as linhas quando a rodada fecha', async () => {
  const { view } = openTreatment(server, {
    view: { list: listOf({ lastRun: OPEN, tables: [atTop()] }) },
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  expect(await main.findByText('Esperando a próxima cópia')).toBeTruthy()
  expect(main.getByRole('button', { name: 'Parar' })).toBeTruthy()

  view.list = listOf({
    lastRun: { state: 'DONE', at: '2026-11-26T17:05:00.000Z' },
    tables: [atTop({ lastRun: built() })],
  })
  await vi.advanceTimersByTimeAsync(5_100)

  expect(await main.findByText('128.402 linhas · tratada às 14:05')).toBeTruthy()
  expect(main.queryByRole('button', { name: 'Parar' })).toBeNull()
})

test('quando a rodada fecha com o foco no Parar, o foco vai para Tratar agora, não para o body', async () => {
  const { view } = openTreatment(server, {
    view: { list: listOf({ lastRun: OPEN, tables: [atTop()] }) },
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  main.getByRole('button', { name: 'Parar' }).focus()

  view.list = listOf({
    lastRun: { state: 'DONE', at: '2026-11-26T17:05:00.000Z' },
    tables: [atTop({ lastRun: built() })],
  })
  await vi.advanceTimersByTimeAsync(5_100)

  await waitFor(() => expect(main.queryByRole('button', { name: 'Parar' })).toBeNull())
  expect(document.activeElement).toBe(main.getByRole('button', { name: 'Tratar agora' }))
})

test('quando a rodada fecha com o foco em outro lugar, o foco fica onde está', async () => {
  const { view } = openTreatment(server, {
    view: { list: listOf({ lastRun: OPEN, tables: [atTop()] }) },
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  const link = await main.findByRole('link', { name: 'Notas e pedidos' })
  link.focus()

  view.list = listOf({
    lastRun: { state: 'DONE', at: '2026-11-26T17:05:00.000Z' },
    tables: [atTop({ lastRun: built() })],
  })
  await vi.advanceTimersByTimeAsync(5_100)

  await waitFor(() => expect(main.queryByRole('button', { name: 'Parar' })).toBeNull())
  expect(document.activeElement).toBe(link)
})

test('com nenhuma rodada aberta, a página abre sem tirar o foco de onde está', async () => {
  openTreatment(server, { view: { list: listOf({ tables: [atTop()] }) } })
  await screen.findByRole('navigation', { name: 'Dados' })
  await within(screen.getByRole('main')).findByRole('button', { name: 'Tratar agora' })
  expect(document.activeElement).toBe(document.body)
})
