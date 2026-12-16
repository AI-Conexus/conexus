import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { clockOf, dayAndMonth } from '../../../platform/dates.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment } from '../../treatment/test-hub.tsx'
import { LIST } from '../test-hub.tsx'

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
