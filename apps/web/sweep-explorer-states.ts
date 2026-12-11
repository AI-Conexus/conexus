import { describeCompanyData, listLakeTables, readCompanyData } from '@conexus/hub-api'
import type { z } from 'zod'
import { failure, ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { MEMBER, OWNER, projectsPage } from './sweep-replies.ts'

const API = `/api/companies/${COMPANY.id}`
const PAGE = `/companies/${COMPANY.id}/data/explorer`
const AT = '2026-11-02T13:02:00.000Z'
const NOTAS = 'bronze.sankhya__notas'

type Described = z.input<(typeof describeCompanyData)['success']['body']>
type Tables = Extract<Described, { kind: 'CATALOG' }>['tables']

const TABLES: Tables = [
  { table: NOTAS, area: 'bronze', label: 'Notas e pedidos', columns: null, copiedAt: AT },
  {
    table: 'bronze.sankhya__notas_itens',
    area: 'bronze',
    label: 'Itens das notas e dos pedidos de venda com o nome mais longo da empresa',
    columns: null,
    copiedAt: AT,
  },
  { table: 'silver.sankhya__notas', area: 'silver', label: 'Venda', columns: null, copiedAt: AT },
]
const COLUMNS = ['nunota', 'dtneg', 'codparc', 'codvend', 'vlrnota', 'observacao_da_nota']

/** Rows wider than any screen, with a cell that has no value. */
const ROWS = {
  kind: 'ROWS',
  columns: COLUMNS.map((name) => ({ name, type: 'varchar' })),
  rows: Array.from({ length: 12 }, (_, at) => [
    String(1000 + at),
    '2026-10-31',
    '42',
    '7',
    '128402.55',
    at % 3 === 0 ? null : 'Entrega combinada para a manhã de segunda',
  ]),
  more: true,
  copiedAt: AT,
} satisfies z.input<(typeof readCompanyData)['success']['body']>

function explorer(tables: Tables = TABLES) {
  return {
    ...OWNER,
    ...projectsPage(COMPANY.id),
    // The tree beside the rail, in Dados, counts the copied tables.
    [`GET ${API}/lake-tables`]: ok(listLakeTables, []),
    [`GET ${API}/data/catalog`]: ok(describeCompanyData, {
      kind: 'CATALOG',
      systems: [],
      tables,
      dialect: 'TRINO',
    }),
    [`POST ${API}/data/read`]: ok(readCompanyData, ROWS),
  }
}

/** The Explorer, so the 320 px and focus checks cover it. */
export const EXPLORER_STATES: State[] = [
  {
    name: 'Explorer, nenhuma tabela escolhida',
    path: PAGE,
    replies: explorer(),
    settle: (p) => waitFor(p, 'Escolha uma tabela à esquerda ou escreva uma consulta.'),
  },
  {
    name: 'Explorer, as primeiras linhas de uma tabela',
    path: `${PAGE}?table=${NOTAS}`,
    replies: explorer(),
    settle: (p) => waitFor(p, 'Mostrando as primeiras 200 linhas'),
  },
  {
    name: 'Explorer, a consulta recusada',
    path: PAGE,
    replies: {
      ...explorer(),
      [`POST ${API}/data/read`]: ok(readCompanyData, {
        kind: 'QUERY_REFUSED',
        message: "line 1:8: Column 'vlr_nota_que_nao_existe' cannot be resolved",
      }),
    },
    async settle(page) {
      await page.getByLabel('Consulta').fill('select vlr_nota_que_nao_existe from bronze.x')
      await page.getByRole('button', { name: 'Consultar' }).click()
      await waitFor(page, /O lake recusou a consulta/)
    },
  },
  {
    name: 'Explorer, o membro sem nenhuma tabela',
    path: PAGE,
    replies: { ...explorer([]), ...MEMBER },
    settle: (p) => waitFor(p, 'Você ainda não lê nenhuma tabela do lake.'),
  },
  {
    name: 'Explorer, o catálogo que falhou',
    path: PAGE,
    replies: { ...explorer(), [`GET ${API}/data/catalog`]: failure('DATABASE_UNAVAILABLE') },
    settle: (p) => waitFor(p, 'Tentar de novo'),
  },
]
