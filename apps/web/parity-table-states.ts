import {
  LakeTableSummary,
  ListedFolder,
  listLakeFolders,
  listLakeTables,
  listTableReaders,
  listTreatedTables,
  readCompanyData,
  TreatedTables,
} from '@conexus/hub-api'
import { ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { COPIED, NOTAS, TABLES, withTreatments } from './sweep-treatment-states.ts'

// The copied table of the r3 captures of card #2274: a Bronze table with rows, up to date or fallen.

const COMPANY_API = `/api/companies/${COMPANY.id}`
const TABLE_PAGE = `/${COMPANY.nickname}/data/bronze/${COPIED.name}`
// Seconds old, so the foot's "há <age>" stays short, as the captures' "há 4 min".
const AT = new Date(Date.now() - 5_000).toISOString()

const RUN = {
  id: '22222222-2222-4222-8222-222222222222',
  startedAt: AT,
  endedAt: AT,
  whole: false,
  attempt: 1,
  retryAt: null,
  read: 64,
  written: 64,
  machine: null,
  stopping: false,
  stoppedBy: null,
  progress: null,
  hiddenTable: false,
  changedColumn: null,
}

function replies(run: Record<string, unknown>): State['replies'] {
  const copy = LakeTableSummary.parse({ ...COPIED, lastRun: { ...RUN, ...run } })
  return {
    ...withTreatments(),
    [`GET ${COMPANY_API}/lake-tables`]: ok(listLakeTables, [copy]),
    [`GET ${COMPANY_API}/lake-tables/${COPIED.id}/runs`]: { status: 200, json: [] },
    [`POST ${COMPANY_API}/data/read`]: ok(readCompanyData, {
      kind: 'ROWS',
      columns: [{ name: 'pagamento', type: 'varchar' }],
      rows: Array.from({ length: 40 }, () => ['pix']),
      more: true,
      copiedAt: AT,
    }),
  }
}

const UP_TO_DATE = replies({ outcome: 'COMPLETE' })
const FALLEN = replies({
  outcome: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  failedTable: null,
  system: null,
})

function state(name: string, path: string, held: State['replies'], shown: string): State {
  return { name, path, replies: held, settle: (page) => waitFor(page, shown) }
}

/** A Prata table of the sales folder, moved as the approved capture draws it. */
const PEDIDOS = 'vendas__pedidos'
const SILVER_TABLE = `${COMPANY_API}/lake-layers/silver/tables/${PEDIDOS}`

const MOVE: State = {
  name: 'Paridade, mover sem tratamento que leia',
  path: `/${COMPANY.nickname}/data/silver/${PEDIDOS}`,
  replies: {
    ...withTreatments(),
    [`GET ${COMPANY_API}/data/treated`]: ok(
      listTreatedTables,
      TreatedTables.parse({ ...TABLES, tables: [{ ...NOTAS, name: PEDIDOS, readBy: [] }] }),
    ),
    [`GET ${COMPANY_API}/lake-layers/silver/folders`]: ok(
      listLakeFolders,
      ['estoque', 'financeiro', 'vendas', 'vendas__norte'].map((path) =>
        ListedFolder.parse({ path, tables: path === 'vendas' ? [PEDIDOS] : [] }),
      ),
    ),
    [`GET ${SILVER_TABLE}/readers`]: ok(listTableReaders, []),
  },
  settle: async (page) => {
    await page.getByRole('button', { name: 'Mover', exact: true }).click()
    await page.getByRole('radio', { name: 'estoque', exact: true }).click()
    await waitFor(page, 'Marcas na própria tabela')
  },
}

export const TABLE_PARITY_STATES: readonly State[] = [
  state('Paridade, uma tabela do Bronze', TABLE_PAGE, UP_TO_DATE, 'Ver mais em Consultas'),
  state('Paridade, uma tabela do Bronze caída', TABLE_PAGE, FALLEN, 'Religar'),
  state(
    'Paridade, a Qualidade de uma tabela do Bronze caída',
    `${TABLE_PAGE}?tab=quality`,
    FALLEN,
    'Religar',
  ),
  MOVE,
]
