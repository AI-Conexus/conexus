import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { clockOf, dayAndMonth } from '../../../platform/dates.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment, venda } from '../../transformation/test-hub.tsx'
import { accepted, endOf, moldView, notNull, unique } from '../../transformation/test-tests.ts'
import { LIST } from '../test-hub.tsx'

// What the capture shows in colour and in words, which a test of the text alone would not see go.
const server = hubServer()
const SILVER = `${LIST}/silver/sankhya__notas`
const ROWS = { kind: 'ROWS' as const, columns: [], rows: [], more: false, copiedAt: null }

function at(hour: number) {
  return new Date(new Date().setHours(hour, 0, 0, 0)).toISOString()
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('a faixa do dia: verde a rodada que escreveu, vermelha a que caiu, sob o título visível', async () => {
  openTreatment(server, {
    path: `${SILVER}?tab=quality`,
    rows: ROWS,
    treatedRuns: [
      { run: '55555555-5555-4555-8555-555555555555', startedAt: at(9), result: built(1, at(9)) },
      {
        run: '66666666-6666-4666-8666-666666666666',
        startedAt: at(8),
        result: { status: 'FAILED', failure: 'TREAT_ENGINE_FAILED', line: null, at: at(8) },
      },
    ],
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const page = await main()
  const strip = within(await page.findByRole('region', { name: 'As últimas 2 execuções, de hoje' }))
  expect(strip.getByRole('heading', { name: 'As últimas 2 execuções, de hoje' })).toBeTruthy()
  const [failed, wrote] = strip.getAllByRole('listitem')
  expect(failed?.className).toContain('bg-danger')
  expect(wrote?.className).toContain('bg-success')
})

test('os sinais das regras: certo verde, trava quebrada vermelha, aviso quebrado âmbar, nunca rodada neutra', async () => {
  openTreatment(server, {
    path: `${SILVER}?tab=quality`,
    rows: ROWS,
    view: {
      list: listOf({
        tables: [
          notas({
            lastRun: built(),
            tests: [
              moldView(notNull('nunota', 'teste_1'), endOf('PASS', 1, 'teste_1')),
              moldView(accepted('status', ['A'], 'teste_2'), endOf('FAIL', 2, 'teste_2')),
              moldView(unique(['nunota'], 'WARN', 'teste_3'), endOf('FAIL', 2, 'teste_3')),
              moldView(notNull('valor', 'teste_4', 'WARN'), null),
            ],
          }),
        ],
      }),
    },
  })
  const page = await main()
  const rules = within(await page.findByRole('list', { name: 'Regras' }))
  const signs = rules
    .getAllByRole('listitem')
    .map((line) => line.querySelector('svg')?.getAttribute('class') ?? '')
  expect(signs[0]).toContain('text-success-text')
  expect(signs[1]).toContain('text-danger-text')
  expect(signs[2]).toContain('text-warning-text')
  expect(signs[3]).toContain('text-text-2')
})

test('Execuções de uma tabela do Ouro pede as rodadas do Ouro, não as da Prata', async () => {
  openTreatment(server, {
    path: `${LIST}/gold/venda?tab=runs`,
    rows: ROWS,
    treatedRunsLayer: 'gold',
    treatedRuns: [
      { run: '55555555-5555-4555-8555-555555555555', startedAt: at(9), result: built(7, at(9)) },
    ],
    view: { list: listOf({ tables: [venda({ lastRun: built(7, at(9)), rows: 7 })] }) },
  })
  const page = await main()
  expect(await page.findByText(`${dayAndMonth(at(9))} ${clockOf(at(9))}`)).toBeTruthy()
})
