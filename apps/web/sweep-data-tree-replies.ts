import { listCompanyAppTables, listLakeFolders, listTreatedTables } from '@conexus/contracts'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'

/** The empty Dados replies. Individual states override them with the data they show. */
export function dataTreeReplies(companyId: string): Replies {
  const company = `/api/companies/${companyId}`
  return {
    ...Object.fromEntries(
      ['bronze', 'silver', 'gold'].map((layer) => [
        `GET ${company}/lake-layers/${layer}/folders`,
        ok(listLakeFolders, []),
      ]),
    ),
    [`GET ${company}/app-tables`]: ok(listCompanyAppTables, { apps: [] }),
    [`GET ${company}/data/treated`]: ok(listTreatedTables, {
      lake: 'CURRENT',
      lastRun: null,
      tables: [],
    }),
  }
}
