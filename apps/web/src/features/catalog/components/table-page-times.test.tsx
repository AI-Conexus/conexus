import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { clockOf, dayAndMonth } from '../../../platform/dates.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, failed, listOf, notas, openTreatment } from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// When a treated table was written and when each of its runs started, as the page says them.
const server = hubServer()
const SILVER = `${LIST}/silver/sankhya__notas`
const ROWS = {
  kind: 'ROWS' as const,
  columns: [{ name: 'NUNOTA', type: 'bigint' }],
  rows: [['1']],
  more: false,
  copiedAt: null,
}
const BUILT_AT = '2026-11-26T17:05:00.000Z'

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('uma tabela da Prata em dia diz escrita às no pé e Atualizada no painel, pela última rodada', async () => {
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    view: { list: listOf({ tables: [notas({ lastRun: built(3, BUILT_AT), rows: 3 })] }) },
  })
  const page = await main()
  expect(await page.findByText(new RegExp(`· escrita às ${clockOf(BUILT_AT)}$`))).toBeTruthy()
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  const details = within(await page.findByRole('region', { name: 'Detalhes' }))
  expect(details.getByText('Atualizada').nextSibling?.textContent).toBe(
    `${dayAndMonth(BUILT_AT)} ${clockOf(BUILT_AT)}`,
  )
})

test('Execuções da Prata diz o dia e a hora de cada rodada e quanto ela levou', async () => {
  openTreatment(server, {
    path: `${SILVER}?tab=runs`,
    rows: ROWS,
    treatedRuns: [
      {
        run: '66666666-6666-4666-8666-666666666666',
        startedAt: '2026-11-25T17:00:00.000Z',
        result: built(128_402, '2026-11-25T17:02:14.000Z'),
      },
    ],
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
  const page = await main()
  const started = '2026-11-25T17:00:00.000Z'
  expect(await page.findByText(`${dayAndMonth(started)} ${clockOf(started)}`)).toBeTruthy()
  expect(page.getByText('2 min 14 s')).toBeTruthy()
})

const COPIED_AT = '2026-11-26T09:41:00.000Z'
const WRITTEN = { ...ROWS, copiedAt: COPIED_AT }

test('uma tabela da Prata que caiu depois de escrita diz escrita às da última escrita boa', async () => {
  openTreatment(server, {
    path: SILVER,
    rows: WRITTEN,
    view: {
      list: listOf({ tables: [notas({ lastRun: failed('TREAT_ENGINE_FAILED'), rows: 3 })] }),
    },
  })
  const page = await main()
  expect(await page.findByText(new RegExp(`· escrita às ${clockOf(COPIED_AT)}$`))).toBeTruthy()
})

test('uma tabela do Bronze que caiu depois de escrita diz escrita às da última escrita boa', async () => {
  const fell = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  openData(
    server,
    { tables: [lakeTable({ lastRun: fell })], rows: WRITTEN },
    `${LIST}/bronze/sankhya__notas`,
  )
  const page = await main()
  expect(await page.findByText(new RegExp(`· escrita às ${clockOf(COPIED_AT)}$`))).toBeTruthy()
})
