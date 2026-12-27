import { readCompanyData } from '@conexus/contracts'
import { screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { hubServer, refusal } from '../../../lib/test-hub.tsx'
import { built, listOf, notas, openTreatment, venda } from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// The Linhas tab of a table as the lake answers its first rows: each answer with its own sentence.
const server = hubServer()
const SILVER = `${LIST}/silver/sankhya__notas`
const BRONZE = `${LIST}/bronze/sankhya__notas`
const NOT_IN_LAKE = 'Não há tabela com esse nome no lake que você lê.'

/** Counts the lake reads and answers each with `NOT_IN_CATALOG`, as the Hub does for a table not yet written. */
function notWritten() {
  const reads = { count: 0 }
  server.use(
    http.post(`*/api/companies/${COMPANY.id}/data/read`, () => {
      reads.count += 1
      return HttpResponse.json(readCompanyData.success.body.parse({ kind: 'NOT_IN_CATALOG' }))
    }),
  )
  return reads
}

function open(rows?: NonNullable<Parameters<typeof openTreatment>[1]>['rows']) {
  openTreatment(server, {
    path: SILVER,
    ...(rows !== undefined && { rows }),
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('o lake ocupado diz que está ocupado, não que a tabela não tem linhas', async () => {
  open({ kind: 'BUSY', waitMs: null })
  const page = await main()
  expect(await page.findByText('O lake está ocupado. Tente de novo em instantes.')).toBeTruthy()
  expect(page.queryByText('Ainda sem linhas.')).toBeNull()
  expect(page.getByRole('tab', { name: 'Colunas 2' })).toBeTruthy()
})

test('leituras demais seguidas dizem a frase de hoje, com Tentar de novo', async () => {
  open()
  server.use(
    http.post(`*/api/companies/${COMPANY.id}/data/read`, () => refusal('LAKE_READS_EXCEEDED')),
  )
  const page = await main()
  expect(
    await page.findByText('Muitas leituras do lake seguidas. Espere um minuto e tente de novo.'),
  ).toBeTruthy()
  expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})

test('uma tabela lida sem nenhuma linha diz Ainda sem linhas', async () => {
  open({
    kind: 'ROWS',
    columns: [{ name: 'nunota', type: 'bigint' }],
    rows: [],
    more: false,
    copiedAt: null,
  })
  const page = await main()
  expect(await page.findByText('Ainda sem linhas.')).toBeTruthy()
})

test('uma tabela do Bronze nunca copiada diz Ainda sem cópia na grade, sem ler o lake', async () => {
  openData(server, { tables: [lakeTable({ lastRun: null })] }, BRONZE)
  const reads = notWritten()
  const page = await main()
  // The state line says it, and so does the grid.
  expect(await page.findAllByText('Ainda sem cópia')).toHaveLength(2)
  expect(page.queryByText(NOT_IN_LAKE)).toBeNull()
  expect(page.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  expect(reads.count).toBe(0)
})

test('uma tabela da Prata nunca tratada diz Ainda não tratada na grade, sem ler o lake', async () => {
  openTreatment(server, { path: SILVER, view: { list: listOf({ tables: [notas()] }) } })
  const reads = notWritten()
  const page = await main()
  // The state line says it, and so does the grid.
  expect(await page.findAllByText('Ainda não tratada')).toHaveLength(2)
  expect(page.queryByText(NOT_IN_LAKE)).toBeNull()
  expect(page.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  expect(reads.count).toBe(0)
})

test('a primeira cópia que caiu antes de escrever diz Ainda sem cópia, não que a tabela não existe', async () => {
  const fell = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun: fell })] }, BRONZE)
  notWritten()
  const page = await main()
  expect(await page.findByText('Ainda sem cópia')).toBeTruthy()
  expect(page.queryByText(NOT_IN_LAKE)).toBeNull()
})

const GOLD_COLUMNS = `${LIST}/gold/venda?tab=columns`

/** An Ouro table lists its columns only through its rows, which this answers with `rows`. */
function openGoldColumns(rows: () => Response | Promise<Response>) {
  openTreatment(server, {
    path: GOLD_COLUMNS,
    view: { list: listOf({ tables: [venda({ lastRun: built(), rows: 3 })] }) },
  })
  server.use(http.post(`*/api/companies/${COMPANY.id}/data/read`, rows))
}

test('as colunas de uma tabela do Ouro ainda não lidas não são "Ainda sem colunas" nem 0', async () => {
  const held = Promise.withResolvers<Response>()
  openGoldColumns(() => held.promise)
  const page = await main()
  const tab = await page.findByRole('tab', { name: 'Colunas' })
  expect(tab.getAttribute('aria-selected')).toBe('true')
  expect(page.queryByText('Ainda sem colunas.')).toBeNull()
  held.resolve(
    HttpResponse.json(
      readCompanyData.success.body.parse({
        kind: 'ROWS',
        columns: [{ name: 'nunota', type: 'bigint' }],
        rows: [],
        more: false,
        copiedAt: null,
      }),
    ),
  )
  expect(await page.findByRole('tab', { name: 'Colunas 1' })).toBeTruthy()
  expect(await page.findByText('nunota')).toBeTruthy()
})

test('as colunas que não dão para ler dizem a falha e Tentar de novo, sem contar 0', async () => {
  openGoldColumns(() => refusal('LAKE_READS_EXCEEDED'))
  const page = await main()
  expect(
    await page.findByText('Muitas leituras do lake seguidas. Espere um minuto e tente de novo.'),
  ).toBeTruthy()
  expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  expect(page.queryByText('Ainda sem colunas.')).toBeNull()
  expect(page.getByRole('tab', { name: 'Colunas' })).toBeTruthy()
})
