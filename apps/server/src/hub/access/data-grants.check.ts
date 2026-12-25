import {
  CompanyId,
  ConnectionAccess,
  ConnectionId,
  defineOperation,
  edit,
  GrantTo,
  LakeAccess,
} from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Open } from '../../platform/edit.ts'
import { answering, asSent, noRule } from '../../platform/edit.ts'
import { answer, serve } from '../../platform/http.ts'

// Never called: `npm run typecheck` fails if the common piece of an edit cannot take the two access
// writes, which move onto it next (card #2350). Both name in the body who is written, and the lake
// one is compared layer by layer.
const InCompany = z.object({ companyId: CompanyId })
const connectionAccess = defineOperation({
  id: 'setConnectionAccess',
  summary: 'The connection access write, as the common piece takes it.',
  method: 'PUT',
  path: '/api/companies/{companyId}/data-grants/connection',
  bodyLimit: 32 * 1024,
  ...edit(z.object({ access: ConnectionAccess }), {
    params: InCompany,
    address: { to: GrantTo, connectionId: ConnectionId },
  }),
  success: { status: 204 },
  failures: ['WRITE_STALE'],
})
const lakeAccess = defineOperation({
  id: 'setLakeAccess',
  summary: 'The lake access write, as the common piece takes it.',
  method: 'PUT',
  path: '/api/companies/{companyId}/data-grants/lake',
  bodyLimit: 32 * 1024,
  ...edit(LakeAccess, { params: InCompany, address: { to: GrantTo } }),
  success: { status: 204 },
  failures: ['WRITE_STALE'],
})

type Standing<S> = Readonly<{
  read: () => Promise<S>
  replace: (next: S, changed: Partial<S>) => Promise<void>
}>

export function accessOnThePiece(
  app: FastifyInstance,
  open: Open,
  connection: Standing<{ access: ConnectionAccess }>,
  lake: Standing<LakeAccess>,
): void {
  serve(app, connectionAccess, async ({ body, edit: sent }) => {
    const done = await sent.commit(open, {
      lock: async () => body.connectionId,
      read: connection.read,
      canonical: asSent,
      valid: noRule,
      write: (_tx, next, _previous, changed) => connection.replace(next, changed),
      already: async () => undefined,
    })
    return answering(done, () => answer(undefined))
  })
  serve(app, lakeAccess, async ({ body, edit: sent }) => {
    const done = await sent.commit(open, {
      lock: async () => body.to,
      read: lake.read,
      canonical: asSent,
      valid: noRule,
      write: (_tx, next, _previous, changed) => lake.replace(next, changed),
      already: async () => undefined,
    })
    return answering(done, () => answer(undefined))
  })
}
