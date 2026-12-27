import type { LakeRun } from '@conexus/contracts'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { tableViewOf } from '../test-catalog.ts'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// When the table was written, as its own read says it: the panel and the grid's foot keep it after a
// round that failed, and the rows are read again when it changes.
const server = hubServer()
const TABLE = lakeTable()
const BRONZE = `${LIST}/bronze/${TABLE.name}`
const WRITTEN = '2026-11-02T13:00:00.000Z'
const WRITTEN_LATER = '2026-11-02T15:00:00.000Z'
const DATA_READ = `*/api/companies/${COMPANY.id}/data/read`

function rowsOf(value: string) {
  return {
    kind: 'ROWS',
    columns: [{ name: 'nunota', type: 'bigint' }],
    rows: [[value]],
    more: false,
    copiedAt: null,
  }
}

/** The Hub answers the table's own read with `writtenAt`, whatever its last round did. */
function ownRead(state: { writtenAt: string; lastRun: LakeRun }) {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/bronze/tables/${TABLE.name}`, () => {
      const view = tableViewOf(
        { tables: [lakeTable({ lastRun: state.lastRun })], treated: null },
        'bronze',
        TABLE.name,
      )
      return HttpResponse.json({ ...view, writtenAt: state.writtenAt })
    }),
  )
}

async function open(role: string, state: Parameters<typeof ownRead>[0]) {
  openData(server, { tables: [lakeTable({ lastRun: state.lastRun })] }, BRONZE, role)
  // After `openData`, so this answer is the one the page gets.
  ownRead(state)
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

afterEach(() => vi.useRealTimers())

test.each(['owner', 'member'])(
  '%s: depois de uma rodada que falhou, o painel e o pé da grade dizem quando a tabela foi escrita',
  async (role) => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-02T16:00:00.000Z') })
    const failed = lakeRun({
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      endedAt: WRITTEN_LATER,
      failedTable: null,
      hiddenTable: false,
      system: null,
      changedColumn: null,
      retryAt: null,
    })
    const page = await open(role, { writtenAt: WRITTEN, lastRun: failed })
    server.use(http.post(DATA_READ, () => HttpResponse.json(rowsOf('7'))))
    expect(await page.findByText(/escrita às 10:00/)).toBeTruthy()
    fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
    const details = within(await page.findByRole('region', { name: 'Detalhes' }))
    expect(details.getByText('Atualizada').nextSibling?.textContent).not.toBe('—')
    expect(details.getByText('Atualizada').nextSibling?.textContent).toContain('10:00')
  },
)

test('a rodada termina com a página aberta: as linhas são lidas de novo, e as antigas ficam até as novas chegarem', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-02T16:00:00.000Z') })
  const state = { writtenAt: WRITTEN, lastRun: lakeRun() }
  const reads = { count: 0 }
  const held = Promise.withResolvers<void>()
  const page = await open('owner', state)
  server.use(
    http.post(DATA_READ, async () => {
      reads.count += 1
      if (reads.count === 2) await held.promise
      return HttpResponse.json(rowsOf(String(reads.count * 111)))
    }),
  )
  expect(await page.findByRole('gridcell', { name: '111' })).toBeTruthy()

  state.writtenAt = WRITTEN_LATER
  await vi.advanceTimersByTimeAsync(61_000)
  await vi.waitFor(() => expect(reads.count).toBe(2))
  expect(page.getByRole('gridcell', { name: '111' })).toBeTruthy()

  held.resolve()
  expect(await page.findByRole('gridcell', { name: '222' })).toBeTruthy()
  expect(reads.count).toBe(2)
})
