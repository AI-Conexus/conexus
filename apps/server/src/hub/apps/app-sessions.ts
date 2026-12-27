import type { PersonId, ProjectId } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import type { Database } from '../../infra/database/database.ts'
import { appSession, checkSession } from './tables.ts'

/**
 * Ends a person's sessions in a Projeto's app, their conferences' too, once their access is taken
 * (security S13), after the commit and through the Hub's login without a company, as `checkCall`
 * ends a replaced one.
 */
export async function endAppSessions(
  deps: { database: Database },
  ids: { projectId: ProjectId; personId: PersonId },
): Promise<void> {
  await deps.database.installation(async (tx) => {
    for (const table of [appSession, checkSession]) {
      await tx
        .delete(table)
        .where(and(eq(table.projectId, ids.projectId), eq(table.personId, ids.personId)))
    }
  })
}
