import {
  describeCompanyData,
  listLakeTables,
  listSavedQueries,
  readCompanyData,
} from '@conexus/hub-api'
import type { z } from 'zod'
import { ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { MEMBER, OWNER, projectsPage } from './sweep-replies.ts'

const API = `/api/companies/${COMPANY.id}`
const PAGE = `/${COMPANY.nickname}/data/queries`
const AT = '2026-11-02T13:02:00.000Z'
const NOTAS = 'bronze.sankhya__notas'
const SAVED = '00000000-0000-4000-8000-000000000001'

type Described = z.input<(typeof describeCompanyData)['success']['body']>
type Tables = Extract<Described, { kind: 'CATALOG' }>['tables']

function listed(table: string, area: Tables[number]['area'], label: string): Tables[number] {
  return { table, area, label, localizedLabel: null, columns: null, copiedAt: AT }
}

const TABLES: Tables = [
  listed(NOTAS, 'bronze', 'Notas e pedidos'),
  listed(
    'bronze.sankhya__notas_itens',
    'bronze',
    'Itens das notas e dos pedidos de venda com o nome mais longo da empresa',
  ),
  listed('silver.sankhya__notas', 'silver', 'Venda'),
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

function consultas(tables: Tables = TABLES) {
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
    [`GET ${API}/data/saved-queries`]: ok(listSavedQueries, {
      queries: [
        {
          id: SAVED,
          name: 'Vendas por vendedor no mês, com o nome mais longo que alguém daria',
          sql: `select * from ${NOTAS}`,
          createdAt: AT,
          owner: { id: 'person-ana', name: 'Ana Lima' },
          mine: true,
          shared: false,
        },
        {
          id: '00000000-0000-4000-8000-000000000002',
          name: 'O que está acabando',
          sql: 'select 1',
          createdAt: AT,
          owner: { id: 'person-bia', name: 'Bia Souza' },
          mine: false,
          shared: true,
        },
      ],
    }),
  }
}

async function run(page: Parameters<State['settle']>[0]) {
  await page.getByRole('button', { name: /^Rodar/ }).click()
}

/** Consultas, so the 320 px and focus checks cover it. */
export const QUERIES_STATES: State[] = [
  {
    name: 'Consultas, a página em branco',
    path: PAGE,
    replies: consultas(),
    settle: (p) => waitFor(p, 'Rode uma consulta para ver o resultado aqui'),
  },
  {
    name: 'Consultas, uma salva aberta com o resultado na grade',
    path: `${PAGE}?saved=${SAVED}`,
    replies: consultas(),
    async settle(page) {
      await run(page)
      await waitFor(page, 'Mostrando as primeiras 200 linhas')
    },
  },
  {
    name: 'Consultas, a consulta recusada',
    path: PAGE,
    replies: {
      ...consultas(),
      [`POST ${API}/data/read`]: ok(readCompanyData, {
        kind: 'QUERY_REFUSED',
        message: "line 1:8: Column 'vlr_nota_que_nao_existe' cannot be resolved",
      }),
    },
    async settle(page) {
      await page
        .getByRole('textbox', { name: 'Consulta' })
        .fill('select vlr_nota_que_nao_existe from bronze.x')
      await run(page)
      await waitFor(page, /O lake recusou a consulta/)
    },
  },
]
