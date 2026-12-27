import {
  listLakeTables,
  listOwnQueries,
  listSavedQueries,
  readCompanyData,
} from '@conexus/contracts'
import type { z } from 'zod'
import { ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { dataTreeReplies } from './sweep-data-tree-replies.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { OWNER, projectsPage } from './sweep-replies.ts'

const API = `/api/companies/${COMPANY.id}`
const PAGE = `/${COMPANY.nickname}/data/queries`
const AT = '2026-11-02T13:02:00.000Z'
const NOTAS = 'bronze.sankhya__notas'
const SAVED = '00000000-0000-4000-8000-000000000001'

/** The saved queries are from yesterday whenever the harness runs, as the captures say. */
function yesterday() {
  return new Date(Date.now() - 86_400_000).toISOString()
}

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
  more: false,
  copiedAt: AT,
} satisfies z.input<(typeof readCompanyData)['success']['body']>

/** The queries of the approved captures, and one whose name is longer than any panel. */
const QUERIES = [
  { id: SAVED, name: 'Vendas de hoje por loja', owner: ['person-rafael', 'Rafael'], mine: true },
  {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Hoje por forma de pagamento',
    owner: ['person-rafael', 'Rafael'],
    mine: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'O que está acabando',
    owner: ['person-marina', 'Marina'],
    mine: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    name: 'Vendas por vendedor no mês, com o nome mais longo que alguém daria',
    owner: ['person-marina', 'Marina'],
    mine: true,
  },
] as const

/** The runs of the approved captures, two of today and one of yesterday; the last never fits a line. */
const RECENT = [
  ['select * from tratado.vendas where dia = current_date order by valor desc', 0],
  ['select loja, vendas from negocio.vendas_do_dia order by vendas desc', 0],
  ['select count(*) from whatsapp.mensagens where recebida_em > current_date', 86_400_000],
] as const

function consultas() {
  return {
    ...OWNER,
    ...projectsPage(COMPANY.id),
    ...dataTreeReplies(COMPANY.id),
    [`GET ${API}/lake-tables`]: ok(listLakeTables, []),
    [`POST ${API}/data/read`]: ok(readCompanyData, ROWS),
    [`GET ${API}/data-reads/own-queries`]: ok(
      listOwnQueries,
      RECENT.map(([query, ago], at) => ({
        id: `00000000-0000-4000-9000-00000000000${at}`,
        at: new Date(Date.now() - ago).toISOString(),
        query,
      })),
    ),
    [`GET ${API}/data/saved-queries`]: ok(listSavedQueries, {
      queries: QUERIES.map((query) => ({
        id: query.id,
        name: query.name,
        sql: `select * from ${NOTAS}`,
        createdAt: yesterday(),
        owner: { id: query.owner[0], name: query.owner[1] },
        mine: query.mine,
        shared: false,
      })),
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
      await page.getByRole('grid', { name: 'Resultado' }).waitFor()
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
