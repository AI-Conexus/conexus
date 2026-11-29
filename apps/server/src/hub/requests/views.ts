import type { CompanyId, PersonId, ProjectId, Role } from '@conexus/hub-api'
import { PublishRequest } from '@conexus/hub-api'
import { and, eq, inArray } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { memberNameColumn } from '../identity/public.ts'
import { projectNameColumn } from '../projects/public.ts'
import { request } from './tables.ts'

type Readers = { identity: Pick<IdentityPorts, 'allows'> }

/**
 * What the bell reads of the request a notice names (`hub/notifications` joins it by id): one who
 * decided and has left the company is no longer named (criterion 19).
 */
const NOTICE_VIEW = {
  projectId: request.projectId,
  projectName: projectNameColumn(request.projectId),
  number: request.number,
  state: request.state,
  reason: request.reason,
  requestedByName: memberNameColumn(request.companyId, request.requestedBy),
  decidedByName: memberNameColumn(request.companyId, request.decidedBy),
}

/** The view of each of these requests the reader may see, by the request's id (the bell joins it by id). */
export async function noticeViewsOf(tx: ReadTx, ids: readonly string[]) {
  const rows = await tx
    .select({ id: request.id, ...NOTICE_VIEW })
    .from(request)
    .where(inArray(request.id, [...ids]))
  return new Map(rows.map((row) => [row.id, row]))
}

export const VIEW = {
  id: request.id,
  number: request.number,
  message: request.message,
  requestedBy: request.requestedBy,
  requestedByName: memberNameColumn(request.companyId, request.requestedBy),
  createdAt: request.createdAt,
}

export type Row = {
  id: string
  number: number
  message: string
  requestedBy: string
  requestedByName: string | null
  createdAt: Date
}

export function viewOf(
  deps: Readers,
  row: Row,
  reader: { personId: PersonId; role: Role },
): PublishRequest {
  const own = row.requestedBy === reader.personId
  return PublishRequest.parse({
    id: row.id,
    number: row.number,
    message: row.message,
    requestedBy: { name: row.requestedByName },
    createdAt: row.createdAt.toISOString(),
    mayDecide: !own && deps.identity.allows(reader.role, 'decideRequest'),
    mayCancel: own,
  })
}

export async function publishRequestOf(
  deps: Readers,
  tx: ReadTx,
  input: { companyId: CompanyId; projectId: ProjectId; personId: PersonId; role: Role },
): Promise<PublishRequest | null> {
  const [row] = await tx
    .select(VIEW)
    .from(request)
    .where(
      and(
        eq(request.companyId, input.companyId),
        eq(request.projectId, input.projectId),
        eq(request.state, 'PENDING'),
      ),
    )
  return row === undefined ? null : viewOf(deps, row, input)
}
