import type { TreatTest } from '@conexus/hub-api'
import {
  getTreatmentModel,
  LakeTableSummary,
  ListedFolder,
  listConnections,
  listLakeFolders,
  listLakeTables,
  listNotifications,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/hub-api'
import type { z } from 'zod'
import { ok } from './layout-harness.ts'
import { SANKHYA } from './src/hub/connectors/utils/test-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { OWNER, projectsPage } from './sweep-replies.ts'
import { notices, tableReplies } from './sweep-table-replies.ts'

const COMPANY_API = `/api/companies/${COMPANY.id}`
const DATA = `/${COMPANY.nickname}/data`
const PAGE = `${DATA}/catalog`
const TREATED = `${COMPANY_API}/data/treated`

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
  testedBy: null,
  account: null,
} as const

export const MODEL_ID = '33333333-3333-4333-8333-333333333333'
const AT = '2026-11-26T17:05:00.000Z'

/** The tests a version of Venda runs, with the longest words a test can show. */
const TESTS = [
  { id: 'teste_1', level: 'BLOCK', kind: 'ACCEPTED_VALUES', column: 'tipmov', values: ['V', 'P'] },
  {
    id: 'teste_2',
    level: 'BLOCK',
    kind: 'MATCH',
    measure: { kind: 'SUM', column: 'vlrnota' },
    control: 'select sum(vlrnota)\nfrom bronze.sankhya__notas',
  },
  {
    id: 'teste_3',
    level: 'WARN',
    kind: 'RELATIONSHIP',
    column: 'codparc',
    to: { layer: 'silver', table: 'sankhya__notas', column: 'codparc' },
  },
] satisfies z.input<typeof TreatTest>[]

const MOLD_TESTS = [
  {
    origin: 'MOLD',
    test: { id: 'chave_nao_vazia_nunota', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' },
    last: { id: 'chave_nao_vazia_nunota', outcome: 'PASS' },
  },
  {
    origin: 'MOLD',
    test: { id: 'chave_unica', level: 'BLOCK', kind: 'UNIQUE', columns: ['nunota'] },
    last: { id: 'chave_unica', outcome: 'PASS' },
  },
] as const

const BOUND = {
  tests: TESTS,
  number: 1,
  sql: 'select nunota\nfrom bronze.sankhya__notas',
  inputs: [{ layer: 'bronze', table: 'sankhya__notas' }],
  hash: 'a'.repeat(64),
  proposedBy: 'Ana Lima',
  proposedAt: '2026-11-25T17:00:00.000Z',
  approvedBy: 'Ana Lima',
  approvedAt: '2026-11-25T17:30:00.000Z',
} as const

const PROPOSAL = {
  ...BOUND,
  number: 2,
  sql: 'select nunota, vlrnota\nfrom bronze.sankhya__notas',
  hash: 'b'.repeat(64),
  approvedBy: null,
  approvedAt: null,
} as const

export const NOTAS = {
  layer: 'silver',
  id: '11111111-1111-4111-8111-111111111111',
  name: 'sankhya__notas',
  label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
  connectionId: MATRIZ.id,
  description: { 'pt-BR': 'Notas fiscais do Sankhya', en: 'Sankhya invoices' },
  columns: [
    {
      name: 'nunota',
      type: { 'pt-BR': 'número', en: 'number' },
      description: { 'pt-BR': 'Chave da nota', en: 'Invoice key' },
    },
    { name: 'dtalter', type: { 'pt-BR': 'data e hora', en: 'date and time' }, description: null },
  ],
  readBy: [{ layer: 'gold', table: 'venda' }],
  lastRun: { status: 'BUILT', rows: 128_402, at: AT },
  ...{ rows: 128_402, bytes: 6_100_000 },
  tests: MOLD_TESTS,
  lastBuiltAt: null,
} as const

const PEDIDOS = {
  ...NOTAS,
  name: 'sankhya__pedidos',
  label: { 'pt-BR': 'Pedidos', en: 'Orders' },
  description: { 'pt-BR': 'Pedidos do Sankhya', en: 'Sankhya orders' },
  readBy: [],
  lastRun: { status: 'FAILED', failure: 'COLUMN_NOT_FOUND', line: 3, at: AT },
  rows: null,
  tests: [],
} as const

const VENDA = {
  layer: 'gold',
  id: MODEL_ID,
  name: 'venda',
  description: 'O que conta como venda',
  active: BOUND,
  proposal: PROPOSAL,
  readBy: [],
  lastRun: { status: 'HELD', tests: [{ id: 'teste_2', outcome: 'FAIL', failures: 1 }], at: AT },
  ...{ rows: 9_120, bytes: 812_000 },
  tests: [
    { origin: 'VERSION', test: TESTS[0], last: { id: 'teste_1', outcome: 'PASS' } },
    { origin: 'VERSION', test: TESTS[1], last: { id: 'teste_2', outcome: 'FAIL', failures: 1 } },
    { origin: 'VERSION', test: TESTS[2], last: { id: 'teste_3', outcome: 'FAIL', failures: 3 } },
  ],
  lastBuiltAt: AT,
} as const

export const TABLES = {
  lake: 'CURRENT',
  lastRun: { state: 'DONE', at: AT },
  tables: [NOTAS, PEDIDOS, VENDA],
} as const

const SILVER_FOLDERS = [
  { path: 'sankhya', tables: [NOTAS.name, PEDIDOS.name] },
  { path: 'vendas', tables: [] },
  { path: 'vendas__regiao_com_o_nome_mais_comprido_da_empresa', tables: [] },
]

const COPIED = LakeTableSummary.parse({
  id: '11111111-1111-4111-8111-111111111111',
  connection: { id: MATRIZ.id, name: MATRIZ.name, connector: MATRIZ.connector },
  name: 'sankhya__notas',
  label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
  description: { 'pt-BR': 'Cabeçalho das notas e pedidos', en: 'Invoice and order headers' },
  source: 'TGFCAB',
  mode: { kind: 'CHANGED', column: 'DTALTER', registry: false },
  interval: '24h',
  startDate: null,
  rows: 118_402,
  bytes: 6_100_000,
  created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
  columns: [],
  lastRun: null,
  next: null,
  missing: null,
})

export const MODEL = {
  id: MODEL_ID,
  name: 'venda',
  description: 'O que conta como venda',
  versions: [PROPOSAL, BOUND],
  active: BOUND,
  proposal: PROPOSAL,
} as const

export function withTreatments() {
  return {
    ...OWNER,
    ...projectsPage(COMPANY.id),
    [`GET ${COMPANY_API}/connections`]: ok(listConnections, {
      connectors: [SANKHYA],
      connections: [MATRIZ],
      mayManage: true,
    }),
    [`GET ${COMPANY_API}/lake-tables`]: ok(listLakeTables, [COPIED]),
    [`GET ${COMPANY_API}/lake-layers/bronze/folders`]: ok(listLakeFolders, [
      ListedFolder.parse({ path: 'sankhya', tables: [COPIED.name] }),
    ]),
    [`GET ${COMPANY_API}/lake-layers/silver/folders`]: ok(listLakeFolders, SILVER_FOLDERS),
    [`GET ${TREATED}`]: ok(listTreatedTables, TreatedTables.parse(TABLES)),
    [`GET ${TREATED}/models/${MODEL_ID}`]: ok(getTreatmentModel, TreatmentModel.parse(MODEL)),
    ...tableReplies(COMPANY_API, AT),
  }
}

/** The screens of the Prata and Ouro layers that hold treatments (U6), so the 320 px and focus checks cover them. */
export const TREATMENT_STATES: State[] = [
  {
    name: 'Dados, a Visão geral com o que espera o sim',
    path: DATA,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Precisa de você'),
  },
  {
    name: 'Dados, a raiz do Catálogo',
    path: PAGE,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'As camadas agora'),
  },
  {
    name: 'Dados, a camada Prata com pastas',
    path: `${PAGE}?layer=silver`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, '2 tabelas'),
  },
  {
    name: 'Dados, a camada Ouro com a versão ligada e a proposta',
    path: `${PAGE}?layer=gold`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Proposta: v2, à espera do sim'),
  },
  {
    name: 'Dados, a tabela tratada',
    path: `${DATA}/silver/sankhya__notas`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Linhas'),
  },
  {
    name: 'Dados, a tabela do Ouro',
    path: `${DATA}/gold/venda`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Linhas'),
  },
  {
    name: 'Dados, Tratamentos com a proposta à espera',
    path: `${DATA}/treatments`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Espera aprovação'),
  },
  {
    name: 'Dados, o tratamento com as versões ao lado',
    path: `${DATA}/treatments/venda`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'venda.sql · v1, ligada'),
  },
  {
    name: 'Dados, a proposta com a diferença',
    path: `${DATA}/treatments/venda/proposal`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'SQL, da v1 ligada para a v2'),
  },
  {
    name: 'Dados, Novo tratamento aberto',
    path: `${DATA}/treatments`,
    replies: withTreatments(),
    settle: async (page) => {
      await page.getByRole('button', { name: 'Novo tratamento' }).click()
      await page.getByRole('dialog', { name: 'Novo tratamento' }).waitFor()
    },
  },
  {
    name: 'Dados, a aba Qualidade de uma tabela travada',
    path: `${DATA}/gold/venda?tab=quality`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Falhou: o número não bateu'),
  },
  {
    name: 'Dados, o painel da tabela aberto',
    path: `${DATA}/gold/venda`,
    replies: withTreatments(),
    settle: async (page) => {
      await page.getByRole('button', { name: 'Detalhes da tabela' }).click()
      await page.getByText('Leituras desta tabela').waitFor()
    },
  },
  {
    name: 'Dados, o sino com os avisos do tratamento',
    path: `${DATA}/treatments`,
    replies: {
      ...withTreatments(),
      [`GET ${COMPANY_API}/notifications`]: ok(listNotifications, notices(AT)),
    },
    settle: async (page) => {
      await waitFor(page, 'Espera aprovação')
      // A phone keeps the bell inside the navigation.
      const menu = page.getByRole('button', { name: /^Abrir navegação/ })
      if (await menu.isVisible()) await menu.click()
      await page.getByRole('button', { name: /^Avisos/ }).click()
      await page.getByText('venda travou').waitFor()
    },
  },
  {
    name: 'Dados, o cartão Ligar aberto',
    path: `${DATA}/treatments/venda/proposal`,
    replies: withTreatments(),
    settle: async (page) => {
      await page.getByRole('button', { name: 'Aprovar a v2' }).click()
      await page.getByRole('alertdialog').waitFor()
    },
  },
]
