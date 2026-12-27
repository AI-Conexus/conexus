import {
  getCompany,
  listCompanyAppTables,
  listConnections,
  listLakeCatalog,
} from '@conexus/contracts'
import { ok } from './layout-harness.ts'
import { SANKHYA } from './src/features/connectors/utils/test-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { dayReplies, OK_RUNS } from './sweep-runs-states.ts'
import { TABLES, withTreatments } from './sweep-treatment-states.ts'

// The lake in the shape of the captures of card #2273: the folders and tables the prototype draws.

const COMPANY_API = `/api/companies/${COMPANY.id}`
const DATA = `/${COMPANY.nickname}/data`
const PAGE = `${DATA}/catalog`

const SYSTEMS = {
  sankhya: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Sankhya', slug: 'matriz' },
  whatsapp: { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'WhatsApp', slug: 'whatsapp' },
  planilhas: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Planilhas', slug: 'planilhas' },
} as const
type System = keyof typeof SYSTEMS

function isSystem(value: string): value is System {
  return Object.hasOwn(SYSTEMS, value)
}

/** The system a Bronze table's name starts with. */
function systemOf(name: string): System {
  const [system = ''] = name.split('__')
  if (!isSystem(system)) throw new Error(`${name}: no system of the lake`)
  return system
}

// The page's clock stands at the replies' instant, so the ages it writes, and where they wrap, never
// follow how long the run took: "4 min 5 s" fits the folder's Frescor and wraps the Visão geral's
// cards, as their captures draw both, and "4 min 10 s" wraps the folder's row too.
const NOW = Date.now()
const WRITTEN_AT = new Date(NOW - (4 * 60_000 + 5_000)).toISOString()
const FELL_AT = new Date(NOW).toISOString()

function run(outcome: 'COMPLETE' | 'ERROR') {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    startedAt: WRITTEN_AT,
    endedAt: outcome === 'ERROR' ? FELL_AT : WRITTEN_AT,
    whole: false,
    attempt: 1,
    retryAt: null,
    outcome,
    ...(outcome === 'ERROR'
      ? { code: 'COPY_SOURCE_UNREACHABLE', failedTable: null, system: null }
      : {}),
    read: 64,
    written: 64,
    machine: null,
    stopping: false,
    stoppedBy: null,
    progress: null,
    hiddenTable: false,
    changedColumn: null,
  }
}

function bronze(name: string, description: string, outcome: 'COMPLETE' | 'ERROR' = 'COMPLETE') {
  const system = systemOf(name)
  return {
    layer: 'bronze',
    name,
    label: null,
    description,
    rows: 18_402,
    freshness: { kind: 'COPY', run: run(outcome) },
    writtenAt: outcome === 'COMPLETE' ? WRITTEN_AT : null,
    connection: { id: SYSTEMS[system].id, name: SYSTEMS[system].name, connector: system },
    next: null,
  }
}

function silver(name: string, description: string) {
  return {
    layer: 'silver',
    name,
    label: null,
    description,
    rows: 1_190,
    freshness: { kind: 'BUILD', state: 'BUILT', at: WRITTEN_AT, builtAt: WRITTEN_AT },
    writtenAt: WRITTEN_AT,
    connection: null,
    next: null,
  }
}

const BRONZE = [
  bronze('sankhya__notas', 'Notas fiscais emitidas'),
  bronze('sankhya__pedidos', 'Cada pedido fechado no ERP'),
  bronze('sankhya__itens_pedido', 'O que entrou em cada pedido'),
  bronze('sankhya__clientes', 'Clientes com cadastro'),
  bronze('sankhya__produtos', 'Cardápio com preço e custo'),
  bronze('sankhya__estoque', 'Saldo por loja'),
  bronze('whatsapp__mensagens', 'Mensagens que chegam'),
  bronze('whatsapp__pedidos', 'Encomendas'),
  bronze('planilhas__escala', 'As escalas'),
]

const SILVER = [
  silver('vendas__pedidos', 'Pedidos das duas fontes, sem repetição'),
  silver('vendas__itens_pedido', 'Itens com preço e custo'),
  silver('vendas__norte__venda', 'A regional Norte'),
  silver('estoque__venda', 'Saldo e movimento'),
  silver('clientes', 'Clientes únicos das duas fontes'),
]

const SILVER_FOLDERS = ['estoque', 'financeiro', 'vendas', 'vendas__norte']

function lake(tables: readonly ReturnType<typeof bronze | typeof silver>[]) {
  // The empty "financeiro" was made on the states' own day, as its capture says.
  const made = new Date(NOW).toISOString()
  const folders = [
    ...['planilhas', 'sankhya', 'whatsapp'].map((path) => ({
      layer: 'bronze',
      path,
      createdAt: null,
    })),
    ...SILVER_FOLDERS.map((path) => ({
      layer: 'silver',
      path,
      createdAt: path === 'financeiro' ? made : null,
    })),
  ]
  return {
    ...withTreatments(),
    [`GET ${COMPANY_API}/lake-catalog`]: ok(
      listLakeCatalog,
      listLakeCatalog.success.body.parse({ folders, tables }),
    ),
    [`GET ${COMPANY_API}/data/treated`]: {
      status: 200,
      json: { lake: 'CURRENT', lastRun: null, tables: [] },
    },
    [`GET ${COMPANY_API}/connections`]: ok(listConnections, {
      connectors: [SANKHYA],
      connections: Object.entries(SYSTEMS).map(([connector, system]) =>
        listConnections.success.body.shape.connections.element.parse({
          ...system,
          connector,
          connectorVersion: '1',
          state: 'ACTIVE',
          linkedBy: null,
          linkedAt: '2026-11-01T12:00:00.000Z',
          testedAt: null,
          refusedAt: null,
          testedBy: null,
          account: null,
          database: null,
        }),
      ),
      mayManage: true,
    }),
    [`GET ${COMPANY_API}/app-tables`]: ok(listCompanyAppTables, { apps: [] }),
  }
}

/**
 * A copy seconds old, for the folder lists: "há <age>" grows while the sheet runs, and from
 * "há 4 min 10 s" a Bronze row's cell wraps and the list is taller than the capture's.
 */
function justWritten(row: ReturnType<typeof bronze>) {
  const at = new Date(Date.now() - 5_000).toISOString()
  return { ...row, freshness: { kind: 'COPY', run: { ...run('COMPLETE'), endedAt: at } } }
}

const LAKE = lake([...BRONZE.map(justWritten), ...SILVER])
const WHATSAPP_FELL = lake([
  bronze('whatsapp__mensagens', 'Mensagens que chegam', 'ERROR'),
  bronze('whatsapp__pedidos', 'Encomendas', 'ERROR'),
])
const MANY_FELL = lake(
  ['mensagens', 'pedidos', 'clientes', 'produtos', 'estoque', 'notas'].map((table) =>
    bronze(`whatsapp__${table}`, 'Mensagens que chegam', 'ERROR'),
  ),
)

/** The captures' company is a short name, which the page's sentences write on one line. */
function named(replies: State['replies']): State['replies'] {
  return {
    ...replies,
    [`GET ${COMPANY_API}`]: ok(getCompany, {
      company: {
        id: COMPANY.id,
        name: 'Empresa de Nome Curto',
        nickname: COMPANY.nickname,
        appsDomain: 'apps.example.test',
      },
      role: 'owner',
      mayInviteAs: [],
      may: mayOf('owner'),
    }),
  }
}

const PROPOSAL_WAITS = named(withTreatments())
const NOTHING_WAITS = named({
  ...withTreatments(),
  ...dayReplies(OK_RUNS, 0),
  [`GET ${COMPANY_API}/data/treated`]: {
    status: 200,
    json: { lake: 'CURRENT', lastRun: null, tables: [] },
  },
})

function state(name: string, path: string, replies: State['replies'], shown: string): State {
  return { name, path, replies, now: NOW, settle: (page) => waitFor(page, shown) }
}

export const FOLDER_PARITY_STATES: readonly State[] = [
  state('Paridade, a camada Bronze', `${PAGE}?layer=bronze`, LAKE, 'Planilhas'),
  state('Paridade, a camada Prata', `${PAGE}?layer=silver`, LAKE, 'silver.clientes'),
  state(
    'Paridade, uma pasta da Prata',
    `${PAGE}?layer=silver&folder=vendas`,
    LAKE,
    'silver.vendas__pedidos',
  ),
  state(
    'Paridade, uma pasta do Bronze',
    `${PAGE}?layer=bronze&folder=sankhya`,
    LAKE,
    'bronze.sankhya__estoque',
  ),
  state('Paridade, uma pasta vazia', `${PAGE}?layer=silver&folder=financeiro`, LAKE, 'Pasta vazia'),
  state(
    'Paridade, uma pasta caída',
    `${PAGE}?layer=bronze&folder=whatsapp`,
    WHATSAPP_FELL,
    'bronze.whatsapp__pedidos',
  ),
  state('Paridade, a Visão geral', DATA, PROPOSAL_WAITS, 'Precisa de você'),
  state('Paridade, a raiz do Catálogo', PAGE, NOTHING_WAITS, 'As camadas agora'),
  state(
    'Paridade, a Visão geral com uma queda',
    DATA,
    named({
      // Every layer holds what was written, so each card says its state and last write.
      ...lake([
        bronze('sankhya__notas', 'Notas fiscais emitidas', 'ERROR'),
        ...BRONZE.slice(1),
        ...SILVER,
        { ...silver('venda', 'Vendas'), layer: 'gold' },
      ]),
      [`GET ${COMPANY_API}/data/treated`]: { status: 200, json: TABLES },
    }),
    'Precisa de você',
  ),
  state(
    'Paridade, a raiz do Catálogo com uma queda',
    PAGE,
    named({
      ...MANY_FELL,
      ...dayReplies(OK_RUNS, 0),
      [`GET ${COMPANY_API}/data/treated`]: {
        status: 200,
        json: { lake: 'CURRENT', lastRun: null, tables: [] },
      },
    }),
    'bronze.whatsapp__notas',
  ),
]
