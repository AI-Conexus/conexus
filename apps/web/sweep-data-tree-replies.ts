import { listLakeFolders, listTreatedTables } from '@conexus/hub-api'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'

/** What the tree of Dados asks on every page of it: no folder and nothing treated. A state with some replies over these. */
export function dataTreeReplies(companyId: string): Replies {
  const company = `/api/companies/${companyId}`
  return {
    ...Object.fromEntries(
      ['bronze', 'silver', 'gold'].map((layer) => [
        `GET ${company}/lake-layers/${layer}/folders`,
        ok(listLakeFolders, []),
      ]),
    ),
    [`GET ${company}/data/treated`]: ok(listTreatedTables, {
      lake: 'CURRENT',
      lastRun: null,
      tables: [],
    }),
  }
}
