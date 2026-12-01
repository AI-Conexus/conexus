import type { OfProject, PersonId } from '@conexus/hub-api'
import { PersonId as PersonIdSchema } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { appAccess } from './tables.ts'

/** Who holds access to the Projeto's app, members or not: with the members, who the app opens to. */
export async function appUsersOf(tx: ReadTx, ids: OfProject): Promise<PersonId[]> {
  const rows = await tx
    .select({ personId: appAccess.personId })
    .from(appAccess)
    .where(and(eq(appAccess.companyId, ids.companyId), eq(appAccess.projectId, ids.projectId)))
  return rows.map((row) => PersonIdSchema.parse(row.personId))
}
