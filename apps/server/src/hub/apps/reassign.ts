import type { CompanyId, Person, PersonId, ProjectId } from '@conexus/hub-api'
import { PersonId as PersonIdSchema } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import { Failure } from '../../platform/failure.ts'
import { recordAdmin } from '../audit/public.ts'
import { answererOf, speakerOf } from '../identity/public.ts'
import type { PublishDeps } from './live.ts'
import { refuseUnreached } from './live.ts'
import type { SendDeps } from './send.ts'
import { liveProject } from './send.ts'
import { app } from './tables.ts'
import { lockApp, manifestAt } from './versions.ts'

/**
 * Gives the published app someone to answer for it, as who decides the requests: the person's role
 * publishes and they reach what the published version declares, the same checks a publish makes.
 * Giving it to who already answers changes nothing.
 */
export function reassignApp(
  deps: SendDeps & PublishDeps,
  input: { person: Person; companyId: CompanyId; projectId: ProjectId; personId: PersonId },
): Promise<void> {
  const { companyId, projectId, personId } = input
  return deps.identity.commandAs(
    { companyId, personId: input.person.id },
    'reassignApp',
    async (tx) => {
      await liveProject(deps, tx, input)
      await lockApp(tx, input)
      const version = await manifestAt(tx, projectId, 'published')
      if (version === null) throw new Failure('APP_NOT_PUBLISHED')
      if ((await speakerOf(tx, companyId, personId)) === undefined)
        throw new Failure('MEMBER_NOT_FOUND')
      if ((await answererOf(tx, companyId, personId)) === undefined)
        throw new Failure('NOT_IN_ROLE', { details: { reason: 'ROLE' } })
      await refuseUnreached(tx, deps, { companyId, projectId, by: personId, version, other: null })
      const [held] = await tx
        .select({ publishedBy: app.publishedBy })
        .from(app)
        .where(eq(app.projectId, projectId))
      const from = held?.publishedBy ?? null
      if (from === personId) return
      await tx.update(app).set({ publishedBy: personId }).where(eq(app.projectId, projectId))
      await recordAdmin(
        tx,
        companyId,
        { personId: input.person.id, kind: 'MEMBER' },
        {
          kind: 'APP_REASSIGNED',
          projectId,
          from: from === null ? null : PersonIdSchema.parse(from),
          subjectPersonId: personId,
        },
      )
    },
  )
}
