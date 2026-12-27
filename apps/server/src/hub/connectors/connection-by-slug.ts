import type { ConnectionDetail, ConnectionSlug } from '@conexus/contracts'
import { ConnectionId } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import { Failure } from '../../platform/failure.ts'
import { detail } from './connections.ts'
import type { Deps, Viewer } from './rows.ts'
import { whoOf } from './rows.ts'
import { connection } from './tables.ts'

/** `detail` of the company's connection with the slug; the id is found under the same admission. */
export async function detailBySlug(
  deps: Deps,
  input: Viewer & { slug: ConnectionSlug },
): Promise<ConnectionDetail> {
  const connectionId = await deps.identity.readAs(whoOf(input), 'readConnections', async (tx) => {
    const [row] = await tx
      .select({ id: connection.id })
      .from(connection)
      .where(and(eq(connection.companyId, input.companyId), eq(connection.slug, input.slug)))
    if (row === undefined) throw new Failure('CONNECTION_NOT_FOUND')
    return ConnectionId.parse(row.id)
  })
  return detail(deps, { person: input.person, companyId: input.companyId, connectionId })
}
