import {
  getConnection,
  getLakeTablesOfConnection,
  LakeRun,
  LakeTableSummary,
  listConnections,
  listLakeCopyRuns,
  listLakeTables,
  listSourceReaders,
} from '@conexus/contracts'
import { ok } from './layout-harness.ts'
import { SANKHYA } from './src/features/connectors/utils/test-fixtures.ts'
import { copiedLake } from './src/features/connectors/utils/test-lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { connectionOf } from './sweep-connections.ts'

// The one source of Fontes' states, which Execuções' failure also draws, for the panel's count.

const API = `/api/companies/${COMPANY.id}`

export const SHOP = connectionOf({
  name: 'WhatsApp da loja',
  slug: 'whatsapp-da-loja',
  state: 'ACTIVE',
})
const ROUND = {
  id: '22222222-2222-4222-8222-222222222222',
  startedAt: '2026-11-02T11:40:00.000Z',
  endedAt: '2026-11-02T11:40:03.000Z',
  whole: false,
  attempt: 1,
}
export const DONE = LakeRun.parse({
  ...ROUND,
  outcome: 'COMPLETE',
  read: 118402,
  written: 118402,
  machine: null,
})
export const FELL = LakeRun.parse({
  ...ROUND,
  outcome: 'ERROR',
  retryAt: null,
  code: 'COPY_SOURCE_UNREACHABLE',
  failedTable: null,
  system: null,
  read: 0,
  written: 0,
  machine: null,
  stopping: false,
  stoppedBy: null,
  hiddenTable: false,
  changedColumn: null,
})

/** The one table the source copies, as the company's list says it. */
function copiedTable(lastRun: LakeRun) {
  return LakeTableSummary.parse({
    id: '33333333-3333-4333-8333-333333333333',
    connection: { id: SHOP.id, name: SHOP.name, connector: SHOP.connector },
    name: 'sankhya__notas',
    label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
    description: { 'pt-BR': 'Cabeçalho das notas e pedidos', en: 'Invoice and order headers' },
    source: 'TGFCAB',
    mode: { kind: 'FULL' },
    interval: '24h',
    startDate: null,
    rows: 118402,
    bytes: null,
    created: null,
    columns: [],
    lastRun,
    next: null,
    missing: null,
  })
}

export function sourceReplies(lastRun: LakeRun) {
  return {
    [`GET ${API}/connections`]: ok(listConnections, {
      connectors: [SANKHYA],
      connections: [SHOP],
      mayManage: true,
    }),
    [`GET ${API}/connections/${SHOP.id}`]: ok(getConnection, { connection: SHOP, notes: [] }),
    [`GET ${API}/lake-tables`]: ok(listLakeTables, [copiedTable(lastRun)]),
    [`GET ${API}/connections/${SHOP.id}/lake-tables`]: ok(
      getLakeTablesOfConnection,
      copiedLake(['TGFCAB'], { lastRun }),
    ),
    [`GET ${API}/connections/${SHOP.id}/lake-copy/runs`]: ok(listLakeCopyRuns, []),
    [`GET ${API}/connections/${SHOP.id}/readers`]: ok(listSourceReaders, [
      { agent: 'CONSTRUTOR', name: null },
      { agent: 'ASSISTANT', name: null },
      { agent: 'APP', name: 'Pedidos de encomenda' },
    ]),
  }
}
