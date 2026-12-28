import { listDataGrants, listTeams } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { hubServer } from '../../../lib/test-hub.tsx'
import {
  bound,
  built,
  failed,
  listOf,
  notas,
  openTreatment,
  venda,
} from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, treatedOf } from '../test-hub.tsx'

// What the old table pages told and the new one keeps: the source that lost the table, why a
// treated table failed, each past run as it ended, and the copy's facts in the panel.
const server = hubServer()
const BASE = `*/api/companies/${COMPANY.id}`
const BRONZE = `${LIST}/bronze/sankhya__notas`
const SILVER = `${LIST}/silver/sankhya__notas`
const ROWS = {
  kind: 'ROWS' as const,
  columns: [{ name: 'NUNOTA', type: 'bigint' }],
  rows: [['1']],
  more: false,
  copiedAt: null,
}

function reads() {
  server.use(
    http.get(`${BASE}/teams`, () => HttpResponse.json(listTeams.success.body.parse({ teams: [] }))),
    http.get(`${BASE}/data-grants`, () =>
      HttpResponse.json(listDataGrants.success.body.parse({ targets: [], apps: [] })),
    ),
  )
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

const GONE =
  'O Conexus não encontrou Notas e pedidos (TGFCAB) neste Sankhya. A cópia segue sem ela e volta a lê-la quando ela aparecer.'

test('uma tabela que sumiu da origem diz Não encontrada e por quê, no alto e em Colunas', async () => {
  openData(server, { tables: [lakeTable({ missing: { kind: 'TABLE' } })], rows: ROWS }, BRONZE)
  const page = await main()
  expect(await page.findByText('Não encontrada')).toBeTruthy()
  expect(page.getByText(GONE)).toBeTruthy()
  fireEvent.click(page.getByRole('tab', { name: /Colunas/ }))
  await waitFor(() => expect(page.getAllByText(GONE)).toHaveLength(2))
})

test('uma tabela da Prata que caiu diz o motivo e a linha do SQL na faixa', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    view: { list: listOf({ tables: [notas({ lastRun: failed('TREAT_ENGINE_FAILED', 3) })] }) },
  })
  const page = await main()
  const banner = within(await page.findByRole('alert'))
  expect(
    banner.getByText('A última execução falhou: o motor de tratamento falhou, na linha 3'),
  ).toBeTruthy()
  // The state line's dot takes the fall's colour.
  expect(document.querySelector('[data-slot="state-dot"]')?.getAttribute('data-tone')).toBe(
    'danger',
  )
})

test('uma tabela da Prata que caiu sem nunca ter sido escrita não diz escrita às', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    view: {
      list: listOf({ tables: [notas({ lastRun: failed('TREAT_ENGINE_FAILED', null), rows: 3 })] }),
    },
  })
  const page = await main()
  expect(await page.findByText(/^3 linhas · mostrando 1/)).toBeTruthy()
  expect(page.queryByText(/escrita às/)).toBeNull()
})

test('Execuções da Prata: cada rodada diz como ela terminou, não o frescor de hoje', async () => {
  reads()
  openTreatment(server, {
    path: `${SILVER}?tab=runs`,
    rows: ROWS,
    treatedRuns: [
      {
        run: '55555555-5555-4555-8555-555555555555',
        startedAt: '2026-11-26T17:00:00.000Z',
        result: { status: 'HELD', tests: [], at: '2026-11-26T17:05:00.000Z' },
      },
      {
        run: '66666666-6666-4666-8666-666666666666',
        startedAt: '2026-11-25T17:00:00.000Z',
        result: built(128_402, '2026-11-25T17:05:00.000Z'),
      },
    ],
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
  const page = await main()
  const held = await page.findByText('Retida na última execução')
  expect(page.getByText(/^128\.402 linhas · tratada às /)).toBeTruthy()
  // Only the runs: the header above them says today's freshness.
  const runs = held.closest<HTMLElement>('ul, ol, table')
  if (runs === null) throw new Error('the run is not inside a list')
  expect(within(runs).getByText(/^128\.402 linhas/)).toBeTruthy()
  expect(within(runs).queryByText(/Em dia/)).toBeNull()
})

test('o painel do Bronze traz Linhas, Atualizada e a Fonte com Gatilho, Próxima e Modo', async () => {
  openData(server, { tables: [lakeTable({ interval: 'MANUAL' })], rows: ROWS }, BRONZE)
  const page = await main()
  fireEvent.click(await page.findByRole('button', { name: 'Detalhes da tabela' }))
  const details = within(await page.findByRole('region', { name: 'Detalhes' }))
  expect(details.getByText('Linhas').nextSibling?.textContent).toBe('118.402')
  expect(details.getByText('Atualizada').nextSibling?.textContent).toMatch(/^02\/11 /)
  const source = within(page.getByRole('region', { name: 'Fonte' }))
  expect(source.getByText('Gatilho').nextSibling?.textContent).toBe('Só manual')
  expect(source.getByText('Próxima').nextSibling?.textContent).toBe('Só manual')
  expect(source.getByText('Modo').nextSibling?.textContent).toBe('Só o que mudou, por DTALTER')
  expect(source.getByText('TGFCAB')).toBeTruthy()
})

test('Qualidade do Bronze mostra as execuções de hoje, uma barra por execução, e a frase das regras', async () => {
  function at(hour: number) {
    return new Date(new Date().setHours(hour, 0, 0, 0)).toISOString()
  }
  const table = lakeTable()
  const runs = [
    lakeRun({ id: '33333333-3333-4333-8333-333333333333', startedAt: at(9), endedAt: at(9) }),
    lakeRun({
      id: '44444444-4444-4444-8444-444444444444',
      startedAt: at(8),
      endedAt: at(8),
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      system: null,
    }),
    lakeRun({ startedAt: '2026-01-02T13:00:00.000Z' }),
  ]
  openData(
    server,
    { tables: [table], rows: ROWS, runs: { [table.id]: runs } },
    `${BRONZE}?tab=quality`,
  )
  const page = await main()

  const strip = within(await page.findByRole('region', { name: 'As últimas 2 execuções, de hoje' }))
  expect(strip.getAllByRole('listitem').map((bar) => bar.textContent)).toEqual([
    '08:00 · Com erro',
    '09:00 · Em dia',
  ])
  expect(page.getByText('Regras por coluna ainda não existem no Bronze.')).toBeTruthy()
})

const READERS = treatedOf([notas({ lastRun: built() }), venda({ active: bound() })])

test('Linhagem do Bronze diz quem lê a tabela: a Prata feita dela e o Ouro que a lê', async () => {
  openData(server, { tables: [lakeTable()], rows: ROWS, treated: READERS }, `${BRONZE}?tab=lineage`)
  const page = await main()
  expect(await page.findByText('Prata › Notas e pedidos')).toBeTruthy()
  expect(page.getByText('Ouro › venda')).toBeTruthy()
  expect(page.queryByText('Nenhuma tabela lê esta.')).toBeNull()
})

test('Linhagem do Bronze para quem não lê os tratamentos não diz que ninguém lê a tabela', async () => {
  openData(
    server,
    { tables: [lakeTable()], rows: ROWS, treated: READERS },
    `${BRONZE}?tab=lineage`,
    'member',
  )
  const page = await main()
  expect(await page.findByText('De onde vem')).toBeTruthy()
  expect(page.queryByText('Lida por')).toBeNull()
  expect(page.queryByText('Nenhuma tabela lê esta.')).toBeNull()
})

test('Qualidade de uma tabela da Prata que não rodou hoje diz isso, não que nunca rodou', async () => {
  reads()
  openTreatment(server, {
    path: `${SILVER}?tab=quality`,
    rows: ROWS,
    treatedRuns: [
      {
        run: '66666666-6666-4666-8666-666666666666',
        startedAt: '2026-11-25T17:00:00.000Z',
        result: built(128_402, '2026-11-25T17:05:00.000Z'),
      },
    ],
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
  const page = await main()
  expect(await page.findByText('Nenhuma execução hoje.')).toBeTruthy()
  expect(page.queryByText('Esta tabela ainda não rodou.')).toBeNull()
})
