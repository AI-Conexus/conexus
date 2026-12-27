import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment } from '../../transformation/test-hub.tsx'
import { endOf, moldView, notNull } from '../../transformation/test-tests.ts'
import { LIST } from '../test-hub.tsx'

// Qualidade of a treated table as the capture r3-tabela-qualidade draws it: today's runs as a
// strip under its heading, then each rule as a sentence with its sign.
const server = hubServer()
const SILVER = `${LIST}/silver/sankhya__notas?tab=quality`
const ROWS = { kind: 'ROWS' as const, columns: [], rows: [], more: false, copiedAt: null }

function at(hour: number) {
  return new Date(new Date().setHours(hour, 0, 0, 0)).toISOString()
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('Qualidade da Prata: as execuções de hoje numa faixa, uma barra cada, e as regras em frases', async () => {
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: [
      {
        run: '55555555-5555-4555-8555-555555555555',
        startedAt: at(9),
        result: built(128_402, at(9)),
      },
      {
        run: '66666666-6666-4666-8666-666666666666',
        startedAt: at(8),
        result: { status: 'FAILED', failure: 'TREAT_ENGINE_FAILED', line: null, at: at(8) },
      },
      {
        run: '77777777-7777-4777-8777-777777777777',
        startedAt: '2026-01-02T13:00:00.000Z',
        result: built(1, '2026-01-02T13:05:00.000Z'),
      },
    ],
    view: {
      list: listOf({
        tables: [notas({ lastRun: built(), tests: [moldView(notNull('nunota'), endOf('PASS'))] })],
      }),
    },
  })
  const page = await main()

  const strip = within(await page.findByRole('region', { name: 'As últimas 2 execuções, de hoje' }))
  const bars = strip.getAllByRole('listitem').map((bar) => bar.textContent)
  expect(bars).toHaveLength(2)
  expect(bars[0]).toMatch(/^08:00 · A última rodada falhou/)
  expect(bars[1]).toMatch(/^09:00 · 128\.402 linhas/)
  const rules = within(page.getByRole('list', { name: 'Regras' }))
  expect(rules.getByText('A coluna nunota nunca vem vazia.')).toBeTruthy()
  expect(rules.getByText('Trava · do molde · Passou')).toBeTruthy()
})
