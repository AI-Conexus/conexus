import {
  AppTableName,
  listAppRows,
  listAppTables,
  listConnections,
  listLakeTables,
  listProjects,
  listTreatedTables,
} from '@conexus/contracts'
import { failure, ok } from './layout-harness.ts'
import { SANKHYA } from './src/features/connectors/utils/test-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { FOLDER_STATES } from './sweep-folder-states.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { MEMBER, OWNER, PROJECT_ID, projectsPage } from './sweep-replies.ts'
import { TREATMENT_STATES, withTreatments } from './sweep-treatment-states.ts'

const COMPANY_API = `/api/companies/${COMPANY.id}`
const PAGE = `/${COMPANY.nickname}/data`
const CATALOG = `${PAGE}/catalog`

const MATRIZ = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  connector: 'sankhya',
  name: 'Matriz',
  slug: 'matriz',
  connectorVersion: '1',
  state: 'ACTIVE',
  linkedBy: null,
  linkedAt: '2026-11-01T12:00:00.000Z',
  testedAt: null,
  refusedAt: null,
  testedBy: null,
  account: null,
  database: null,
} as const

/** Dados of an owner whose company links the systems of `connections`. */
function dataPage(connections: (typeof MATRIZ)[]) {
  return {
    ...OWNER,
    ...projectsPage(COMPANY.id),
    [`GET ${COMPANY_API}/connections`]: ok(listConnections, {
      connectors: [SANKHYA],
      connections,
      mayManage: true,
    }),
    [`GET ${COMPANY_API}/lake-tables`]: ok(listLakeTables, []),
    [`GET ${COMPANY_API}/data/treated`]: ok(listTreatedTables, {
      lake: 'CURRENT',
      lastRun: null,
      tables: [],
    }),
  }
}

const WITH_APP = {
  id: PROJECT_ID,
  name: 'Vendedores',
  addressName: 'vendedores',
  createdAt: '2026-10-17T12:00:00.000Z',
  appVersion: 2,
  publishedVersion: 2,
}

function appsPage() {
  return {
    ...dataPage([MATRIZ]),
    [`GET ${COMPANY_API}/projects`]: ok(listProjects, {
      projects: [WITH_APP],
      next: { kind: 'END' },
      databaseReady: true,
    }),
    [`GET ${COMPANY_API}/projects/${PROJECT_ID}/tables`]: ok(listAppTables, {
      kind: 'TABLES',
      tables: [
        { name: AppTableName.parse('clientes'), rows: { kind: 'EXACT', rows: 1284 } },
        { name: AppTableName.parse('sobras'), rows: { kind: 'UNKNOWN' } },
      ],
    }),
    // Each row opens its table, so a row that keeps focus preloads it.
    ...Object.fromEntries(
      ['clientes', 'sobras'].map((table) => [
        `GET ${COMPANY_API}/projects/${PROJECT_ID}/tables/${table}/rows`,
        ok(listAppRows, { columns: [], rows: [], next: { kind: 'END' } }),
      ]),
    ),
  }
}

/** The layers and the empty states of Dados. */
export const LAYER_STATES: State[] = [
  {
    name: 'Dados, a primeira vez: o sistema sem tabela copiada',
    path: `${CATALOG}?layer=bronze`,
    replies: dataPage([MATRIZ]),
    settle: (p) => waitFor(p, 'Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  },
  {
    name: 'Dados, a Visão geral com a leitura que falhou',
    path: PAGE,
    replies: {
      ...withTreatments(),
      [`GET ${COMPANY_API}/connections`]: failure('DATABASE_UNAVAILABLE'),
    },
    settle: (p) => waitFor(p, 'Tentar de novo'),
  },
  {
    name: 'Dados, a camada Prata vazia',
    path: `${CATALOG}?layer=silver`,
    replies: dataPage([MATRIZ]),
    settle: (p) => waitFor(p, 'Nenhuma tabela tratada'),
  },
  {
    name: 'Dados, a camada Ouro vazia',
    path: `${CATALOG}?layer=gold`,
    replies: dataPage([MATRIZ]),
    settle: (p) => waitFor(p, 'Nenhum tratamento ainda'),
  },
  {
    name: 'Dados, a camada Apps',
    path: `${CATALOG}?layer=apps`,
    replies: appsPage(),
    settle: (p) => waitFor(p, 'Publicado · v2'),
  },
  {
    name: 'Dados, nenhum sistema ligado',
    path: PAGE,
    replies: dataPage([]),
    settle: (p) => waitFor(p, 'Nenhum sistema ligado ainda'),
  },
  {
    name: 'Dados, o membro',
    path: PAGE,
    replies: { ...dataPage([MATRIZ]), ...MEMBER },
    settle: (p) => waitFor(p, 'Seu papel ainda não lê nenhuma tabela.'),
  },
  ...TREATMENT_STATES,
  ...FOLDER_STATES,
]
