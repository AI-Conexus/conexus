import { getCompany, getHealth, listSavedQueries } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { answer, serve } from '../../platform/http.ts'
import type { Door } from './door.ts'
import { serveMember } from './door.ts'
import type { memberDoors } from './member-doors.ts'

// Never called: `npm run typecheck` fails if the gate takes an operation with no declared member
// action, if plain `serve` takes a declared one, or if a locking action opens a read (T9).
export function ungated(
  app: FastifyInstance,
  doors: ReturnType<typeof memberDoors>,
  locking: Door<'createProject'>,
): void {
  // @ts-expect-error: `getCompany` declares no access, so the gate has nothing to admit by.
  serveMember(app, doors, getCompany, async () => answer(undefined as never))
  const misnamed = { ...listSavedQueries, access: 'readSavedQuery' } as const
  // @ts-expect-error: the declared name is no member action of the table.
  serveMember(app, doors, misnamed, async () => answer({ queries: [] }))
  const open = { ...listSavedQueries, session: 'none' } as const
  // @ts-expect-error: an operation with no session has no person to admit.
  serveMember(app, doors, open, async () => answer({ queries: [] }))
  // @ts-expect-error: a declared operation is served by the gate alone.
  serve(app, listSavedQueries, () => answer({ queries: [] }))
  // @ts-expect-error: a locking action cannot run in a read-only transaction.
  locking.read(async () => undefined)
  serve(app, getHealth, () => answer(undefined as never))
}
