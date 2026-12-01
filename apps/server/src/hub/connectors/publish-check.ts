import type { PersonId } from '@conexus/hub-api'
import { ConnectionId, ConnectorId, OperationId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { IdentityPorts } from '../identity/public.ts'
import { speakerOf } from '../identity/public.ts'
import { ungranted } from './grants.ts'
import { operationLabel } from './operation-facts.ts'
import { projectConnection } from './tables.ts'

export type UngrantedBy = (
  tx: Parameters<typeof ungranted>[0],
  ids: Parameters<typeof ungranted>[1],
  declared: Parameters<typeof ungranted>[2],
  by: PersonId,
) => Promise<
  readonly {
    connector: string
    operation: string | null
    reason: 'NOT_GRANTED' | 'NOT_IN_ROLE'
    /** The operation's label in the kit, which the refusal says to the person. */
    label?: string
  }[]
>

/**
 * What Publicar lacks for a version that declares reads: first what the Projeto does not grant,
 * then the first declared operation the role of who publishes does not hold (decision C1). The
 * published version then reads as who published it, within what it declares (step C, U4).
 */
function refusedByRole(each: { connector: string; operation: string | null }) {
  const label = each.operation === null ? undefined : operationLabel(each.connector, each.operation)
  return { ...each, reason: 'NOT_IN_ROLE' as const, ...(label === undefined ? {} : { label }) }
}

export function ungrantedBy(identity: Pick<IdentityPorts, 'mayUseEach'>): UngrantedBy {
  return async (tx, ids, declared, by) => {
    const lacking = await ungranted(tx, ids, declared)
    if (lacking.length > 0)
      return lacking.map((each) => ({ ...each, reason: 'NOT_GRANTED' as const }))
    const targets = declared.flatMap((one) =>
      one.operations.map((operation) => ({ connector: one.connector, operation })),
    )
    const speaker = await speakerOf(tx, ids.companyId, by)
    if (speaker === undefined) return targets.slice(0, 1).map(refusedByRole)
    const homes = await tx
      .select({ id: projectConnection.connectionId, connector: projectConnection.connectorId })
      .from(projectConnection)
      .where(eq(projectConnection.projectId, ids.projectId))
    // Each declared operation runs on every connection of its connector the Projeto releases, so who
    // publishes must reach it on each of them, not on one.
    const asked = targets.flatMap((each) =>
      homes
        .filter((row) => row.connector === each.connector)
        .map((row) => ({
          each,
          target: {
            connectionId: ConnectionId.parse(row.id),
            connectorId: ConnectorId.parse(each.connector),
            operationId: OperationId.parse(each.operation),
          },
        })),
    )
    const answers = await identity.mayUseEach(
      ids.companyId,
      speaker,
      asked.map(({ target }) => target),
      tx,
    )
    const refused = asked.filter((_, index) => !answers[index]).map(({ each }) => each)
    return refused.slice(0, 1).map(refusedByRole)
  }
}
