import type { RowCount } from '@conexus/contracts'
import { AppTableName, listAppRows, listAppTables, listCompanyAppTables } from '@conexus/contracts'
import { failure, ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { OWNER, PROJECT_ID, PROJECT_NAME, projectsPage } from './sweep-replies.ts'
import { withTreatments } from './sweep-treatment-states.ts'

const PROJECT = `/api/companies/${COMPANY.id}/projects/${PROJECT_ID}`
const PAGE = `/${COMPANY.nickname}/projects/${PROJECT_ID}/data`

const LISTED = [
  { name: 'anotacoes', rows: { kind: 'EXACT', rows: 37 } },
  { name: 'clientes', rows: { kind: 'EXACT', rows: 1284 } },
  { name: 'metas', rows: { kind: 'EXACT', rows: 0 } },
  {
    name: 'pedidos_com_um_nome_muito_comprido_para_a_lista',
    rows: { kind: 'OVER' },
  },
  { name: 'relatorios', rows: { kind: 'UNKNOWN' } },
] as const
type Listed = readonly { name: string; rows: RowCount }[]

function tablesOf(listed: Listed) {
  return listed.map((table) => ({ ...table, name: AppTableName.parse(table.name) }))
}
const TABLES = ok(listAppTables, { kind: 'TABLES', tables: tablesOf(LISTED) })
const NO_ROWS = ok(listAppRows, { columns: [], rows: [], next: { kind: 'END' } })
const COMPANY_TABLES = `GET /api/companies/${COMPANY.id}/app-tables`
const OVERVIEW = `/${COMPANY.nickname}/data`
const PROJECT_LABEL = { id: PROJECT_ID, name: PROJECT_NAME }

/** The owner's Projeto with its tables listed, and what one table's rows answer; the list's links preload the others. */
function dataPage(table: string, rows: ReturnType<typeof ok> | ReturnType<typeof failure>) {
  return {
    ...OWNER,
    ...projectsPage(COMPANY.id),
    [`GET ${PROJECT}/tables`]: TABLES,
    ...Object.fromEntries(
      LISTED.map(({ name }) => [`GET ${PROJECT}/tables/${name}/rows`, NO_ROWS]),
    ),
    [`GET ${PROJECT}/tables/${table}/rows`]: rows,
  }
}

const COLUMNS = Array.from({ length: 12 }, (_, at) => ({ name: `coluna_${at + 1}` }))
const WIDE_ROW = COLUMNS.map((_, at) =>
  at % 4 === 3
    ? null
    : {
        text: 'um texto bem comprido que a célula corta em cem letras, sem quebrar a linha da tabela e sem rolar a página'.slice(
          0,
          100,
        ),
        cut: at % 4 === 1,
      },
)

// The screens capacity 1 brings: the Projeto's Dados, its list of tables and one table's rows.
export const DATA_STATES: State[] = [
  {
    name: 'Dados, a Visão geral com a contagem dos apps',
    path: OVERVIEW,
    replies: {
      ...withTreatments(),
      [COMPANY_TABLES]: ok(listCompanyAppTables, {
        apps: [{ project: PROJECT_LABEL, tables: { kind: 'COUNTED', count: 5 } }],
      }),
    },
    settle: (p) => waitFor(p, '5 tabelas em 1 app'),
  },
  {
    name: 'Dados, a raiz do Catálogo com um app indisponível',
    path: `${OVERVIEW}/catalog`,
    replies: {
      ...withTreatments(),
      [COMPANY_TABLES]: ok(listCompanyAppTables, {
        apps: [{ project: PROJECT_LABEL, tables: { kind: 'UNAVAILABLE' } }],
      }),
    },
    settle: (p) => waitFor(p, 'O banco do app não respondeu.'),
  },
  {
    name: 'Dados, a lista de tabelas',
    path: PAGE,
    replies: dataPage(
      'clientes',
      ok(listAppRows, { columns: [], rows: [], next: { kind: 'END' } }),
    ),
    settle: (p) => waitFor(p, 'mais de 10.000'),
  },
  {
    name: 'Dados, uma tabela larga com texto cortado e células sem valor',
    path: `${PAGE}/clientes`,
    replies: dataPage(
      'clientes',
      ok(listAppRows, { columns: COLUMNS, rows: [WIDE_ROW, WIDE_ROW], next: { kind: 'END' } }),
    ),
    settle: (p) => waitFor(p, 'coluna_12'),
  },
  {
    name: 'Dados, uma tabela vazia',
    path: `${PAGE}/metas`,
    replies: dataPage(
      'metas',
      ok(listAppRows, {
        columns: [{ name: 'id' }, { name: 'nota' }],
        rows: [],
        next: { kind: 'END' },
      }),
    ),
    settle: (p) => waitFor(p, 'Esta tabela ainda não tem linhas.'),
  },
  {
    name: 'Dados, uma tabela com colunas demais',
    path: `${PAGE}/clientes`,
    replies: dataPage('clientes', failure('APP_TABLE_TOO_WIDE')),
    settle: (p) => waitFor(p, 'Esta tabela tem colunas demais para mostrar aqui.'),
  },
  {
    name: 'Dados, o banco do app que não respondeu',
    path: `${PAGE}/clientes`,
    replies: dataPage('clientes', failure('APP_DATABASE_UNAVAILABLE')),
    settle: (p) => waitFor(p, 'O banco do app não respondeu.'),
  },
  // The shapes of two approved captures (card #2265): a Bronze layer with a system's folder, and a
  // table the copy wrote, both read by `parity.layout.test.ts`.
  {
    name: 'Dados, a camada Bronze com a pasta de um sistema',
    path: `${OVERVIEW}/catalog?layer=bronze`,
    replies: withTreatments(),
    settle: (p) => p.getByRole('heading', { level: 1, name: 'Bronze' }).waitFor(),
  },
  {
    name: 'Dados, uma tabela do Bronze',
    path: `${OVERVIEW}/bronze/sankhya__notas`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Linhas'),
  },
]
