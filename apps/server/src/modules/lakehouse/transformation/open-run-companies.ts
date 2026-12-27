import type { CompanyId } from '@conexus/contracts'
import { CompanyId as CompanyIdSchema } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { Database } from '../../../infra/database/database.ts'

/**
 * The companies with an open run, read by the Hub's own login: not by their connections, since a run
 * outlives the disconnection of the only one.
 */
export async function companiesWithOpenRuns(database: Database): Promise<CompanyId[]> {
  const found = await database.installationRead((tx) =>
    tx.execute(sql`select company_id from treatment.companies_with_open_runs()`),
  )
  return found.rows.map((row) => CompanyIdSchema.parse(Object(row).company_id))
}
