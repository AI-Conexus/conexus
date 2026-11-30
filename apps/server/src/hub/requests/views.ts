import { Manifest } from '@conexus/app-contract'
import type { CompanyId, Opens, PersonId, ProjectId } from '@conexus/hub-api'
import { PublishRequest } from '@conexus/hub-api'
import { and, eq, inArray } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { keptVersionOf } from '../apps/public.ts'
import { memberNameColumn } from '../identity/public.ts'
import { projectNameColumn } from '../projects/public.ts'
import { request } from './tables.ts'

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

/** The request as the reader sees it; `decides` is what the reader's admission read of `decideRequest`. */
export function viewOf(row: Row, reader: { personId: PersonId; decides: boolean }): PublishRequest {
  const own = row.requestedBy === reader.personId
  return PublishRequest.parse({
    id: row.id,
    number: row.number,
    message: row.message,
    requestedBy: { name: row.requestedByName },
    createdAt: row.createdAt.toISOString(),
    mayDecide: !own && reader.decides,
    mayCancel: own,
    opens: [],
  })
}

/** Who passes to read what a version declares once who decides publishes it; the connectors answer. */
export type OpensOf = (
  tx: ReadTx,
  input: { companyId: CompanyId; projectId: ProjectId; version: Manifest },
) => Promise<Opens[]>

/** The Projeto's open request as the reader sees it, with who passes to read for who decides it. */
export async function publishRequestOf(
  deps: { opensOf: OpensOf },
  tx: ReadTx,
  input: { companyId: CompanyId; projectId: ProjectId; personId: PersonId; decides: boolean },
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
  if (row === undefined) return null
  const view = viewOf(row, input)
  if (!view.mayDecide) return view
  const kept = await keptVersionOf(tx, { projectId: input.projectId, number: row.number })
  if (kept === undefined) return view
  const version = Manifest.parse(kept.manifest)
  const { companyId, projectId } = input
  return {
    ...view,
    opens: await deps.opensOf(tx, { companyId, projectId, version }),
  }
}
