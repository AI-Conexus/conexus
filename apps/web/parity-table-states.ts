import {
  FAILURES,
  getTableMoveReach,
  LakeTableSummary,
  ListedFolder,
  listLakeFolders,
  listLakeTables,
  listTableReaders,
  listTreatedTables,
  readCompanyData,
  TreatedTables,
} from '@conexus/contracts'
import type { Page } from 'playwright-core'
import { ok } from './layout-harness.ts'
import { COMPANY, problemOf } from './src/platform/fixtures.ts'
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

/** The two Ouro treatments that read the table, as the approved captures name them. */
const READERS = [
  { id: '33333333-3333-4333-8333-333333333333', name: 'vendas__vendas_do_dia' },
  { id: '44444444-4444-4444-8444-444444444444', name: 'vendas__ticket_medio' },
]

/** The Mover over the Prata table, `into` chosen, with who the captures say stops reading it. */
function moveState(
  name: string,
  held: Readonly<{
    into: string
    readers: typeof READERS
    gains?: readonly object[]
    replies?: State['replies']
  }>,
  after: (page: Page) => Promise<void>,
): State {
  return {
    name,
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
      [`GET ${SILVER_TABLE}/readers`]: ok(listTableReaders, held.readers),
      [`GET ${SILVER_TABLE}/move-reach`]: ok(
        getTableMoveReach,
        getTableMoveReach.success.body.parse({
          loses: [
            { kind: 'TEAM', teamId: 'v'.repeat(32), name: 'Grupo Vendas' },
            { kind: 'PERSON', personId: 'caio', name: 'Caio Lima' },
          ],
          gains: held.gains ?? [],
        }),
      ),
      ...held.replies,
    },
    settle: async (page) => {
      await page.getByRole('button', { name: 'Mover', exact: true }).click()
      await page.getByRole('radio', { name: held.into, exact: true }).click()
      await waitFor(page, 'Marca feita na própria tabela vai junto')
      await after(page)
    },
  }
}

const MOVES: readonly State[] = [
  moveState(
    'Paridade, mover sem tratamento que leia',
    {
      into: 'estoque',
      readers: [],
      gains: [
        { kind: 'TEAM', teamId: 'e'.repeat(32), name: 'Grupo Estoque' },
        { kind: 'PERSON', personId: 'bruna', name: 'Bruna Reis' },
      ],
    },
    async () => undefined,
  ),
  moveState('Paridade, mover com quem lê', { into: 'financeiro', readers: READERS }, async (page) =>
    waitFor(page, 'gold.vendas__ticket_medio'),
  ),
  moveState(
    'Paridade, mover recusado',
    {
      into: 'financeiro',
      readers: READERS,
      replies: {
        [`POST ${SILVER_TABLE}/move`]: {
          status: FAILURES.LAKE_TABLE_MOVE_UNREWRITABLE.status,
          json: {
            ...problemOf('LAKE_TABLE_MOVE_UNREWRITABLE'),
            table: 'gold.vendas__vendas_do_dia',
          },
        },
      },
    },
    async (page) => {
      await page.getByRole('button', { name: 'Mover', exact: true }).click()
      await waitFor(page, 'Não dá para mover agora.')
    },
  ),
]

export const TABLE_PARITY_STATES: readonly State[] = [
  state('Paridade, uma tabela do Bronze', TABLE_PAGE, UP_TO_DATE, 'Ver mais em Consultas'),
  state('Paridade, uma tabela do Bronze caída', TABLE_PAGE, FALLEN, 'Copiar de novo'),
  state(
    'Paridade, a Qualidade de uma tabela do Bronze caída',
    `${TABLE_PAGE}?tab=quality`,
    FALLEN,
    'Copiar de novo',
  ),
  ...MOVES,
]
