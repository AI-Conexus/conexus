import type { ConnectorId } from '@conexus/connectors'
import type { CompanyId, ConnectionSlug } from '@conexus/contracts'
import { connectionSlugOf } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { CommandTx } from '../../infra/database/database.ts'
import { transactionLock } from '../../infra/database/database.ts'
import { connection } from './tables.ts'

/**
 * The slug of the connection this transaction is about to insert. Two links at once in a company
 * would read the same slugs as free, so the second waits for the first one's commit.
 */
export async function newSlug(
  tx: CommandTx,
  input: { companyId: CompanyId; connectorId: ConnectorId; name: string },
): Promise<ConnectionSlug> {
  const { companyId, connectorId, name } = input
  await transactionLock(tx, `conexus.connection-slug:${companyId}`)
  const rows = await tx
    .select({ slug: connection.slug })
    .from(connection)
    .where(eq(connection.companyId, companyId))
  const taken = new Set(rows.map((row) => row.slug))
  return connectionSlugOf({ name, connectorId, taken })
}
