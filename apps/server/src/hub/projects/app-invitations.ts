import { RoleName } from '@conexus/app-contract'
import type {
  AppAccessInvitation,
  AppEntry,
  InvitationId,
  OfProject,
  Person,
  PersonId,
} from '@conexus/contracts'
import {
  AppInvitationView,
  CompanyId as CompanyIdSchema,
  Email,
  InvitationId as InvitationIdSchema,
  PersonId as PersonIdSchema,
  ProjectId as ProjectIdSchema,
} from '@conexus/contracts'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, ReadTx, Scope } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { AppInvitationLink } from '../../platform/identity/index.ts'
import type { AccessDeps } from './app-access.ts'
import { appOf, liveProject, MANAGER_ORDER, uses, whoOf } from './app-access.ts'
import { LIVE } from './app-invitation-rows.ts'
import { appAccess, appInvitation } from './tables.ts'

const Status = z.enum(['pending', 'accepted', 'rejected', 'canceled'])
export const Row = z.object({
  id: InvitationIdSchema,
  email: Email,
  projectId: ProjectIdSchema,
  role: RoleName.nullable(),
  expiresAt: z.date(),
  revision: z.number().int().nonnegative(),
})
export const columns = {
  id: appInvitation.id,
  email: appInvitation.email,
  projectId: appInvitation.projectId,
  role: appInvitation.role,
  expiresAt: appInvitation.expiresAt,
  revision: appInvitation.revision,
}
export const AttemptRow = Row.extend({
  status: Status,
  live: z.boolean(),
  unmailed: z.boolean(),
})

export type AppInvite = OfProject & {
  person: Person
  email: Email
  role: string | null
  attemptKey: string
}

export function appInvitationOf(row: z.infer<typeof Row>): AppAccessInvitation {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    expiresAt: row.expiresAt.toISOString(),
  }
}

/** Cancels an app's open invitation: a repeat answers as the first, an accepted one is not found. */
export function cancelAppInvitationCommand(deps: AccessDeps) {
  return (input: OfProject & { person: Person; invitationId: InvitationId }) =>
    deps.identity.commandAs(
      whoOf(input),
      'manageAppAccess',
      async (tx, admitted) => {
        await liveProject(tx, input, admitted)
        const [found] = await tx
          .select({ status: appInvitation.status })
          .from(appInvitation)
          .where(
            and(
              eq(appInvitation.id, input.invitationId),
              eq(appInvitation.companyId, input.companyId),
              eq(appInvitation.projectId, input.projectId),
            ),
          )
        const status = Status.optional().parse(found?.status)
        if (status === 'canceled') return false
        if (status !== 'pending') throw new Failure('NOT_FOUND')
        await tx
          .update(appInvitation)
          .set({ status: 'canceled', revision: sql`${appInvitation.revision} + 1` })
          .where(eq(appInvitation.id, input.invitationId))
        return true
      },
      MANAGER_ORDER,
    )
}

type OfLink = { invitationId: InvitationId; person: Person | undefined }

/** The link's scope: the invitation its address names, and the person signed in, if any. */
function linkScope(input: OfLink): Scope {
  return {
    kind: 'INVITATION',
    invitationId: input.invitationId,
    personId: input.person?.id ?? null,
  }
}

const LinkRow = Row.extend({
  status: Status,
  live: z.boolean(),
  companyId: CompanyIdSchema,
  inviterId: PersonIdSchema,
})

async function linkRow(tx: ReadTx, invitationId: InvitationId) {
  const [found] = await tx
    .select({
      ...columns,
      status: appInvitation.status,
      live: sql<boolean>`${LIVE}`,
      companyId: appInvitation.companyId,
      inviterId: appInvitation.inviterId,
    })
    .from(appInvitation)
    .where(eq(appInvitation.id, invitationId))
  const row = LinkRow.optional().parse(found)
  if (row === undefined) throw new Failure('NOT_FOUND')
  return row
}

async function inviterNameOf(deps: AccessDeps, tx: ReadTx, personId: PersonId) {
  const name = await deps.identity.personNameOf(tx, personId)
  if (name === undefined) {
    throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'inviter not read' } })
  }
  return name
}

const STATES = { accepted: 'ACCEPTED', canceled: 'CANCELED', rejected: 'DECLINED' } as const

function stateOf(row: z.infer<typeof LinkRow>) {
  if (row.status === 'pending') return row.live ? 'PENDING' : 'EXPIRED'
  return STATES[row.status]
}

/** Whether the link names an invitation to an app, not one to the company. */
function ownsAppInvitation(deps: AccessDeps, invitationId: InvitationId) {
  return deps.database.read(linkScope({ invitationId, person: undefined }), async (tx) => {
    const [found] = await tx
      .select({ id: appInvitation.id })
      .from(appInvitation)
      .where(eq(appInvitation.id, invitationId))
    return found !== undefined
  })
}

/**
 * The invitation its link names, as the person who opens it reads it: the app, the company's name
 * and who invited, never a place in the company. Another person's session sees only its own address.
 */
function readAppInvitation(deps: AccessDeps, input: OfLink) {
  const { person, invitationId } = input
  return deps.database.read(linkScope(input), async (tx): Promise<AppInvitationView> => {
    const row = await linkRow(tx, invitationId)
    if (person !== undefined && row.email !== person.email.toLowerCase()) {
      return AppInvitationView.parse({ kind: 'OTHER', signedInAs: person.email })
    }
    const ids = { companyId: row.companyId, projectId: row.projectId }
    const company = await deps.identity.companyOf(tx, ids.companyId)
    const app = await appOf(deps, tx, ids)
    const state = stateOf(row)
    if (
      state === 'ACCEPTED' &&
      person !== undefined &&
      app !== undefined &&
      (await uses(tx, { projectId: row.projectId, personId: person.id }))
    ) {
      return AppInvitationView.parse({
        kind: 'JOINED',
        company,
        app: { ...app, companyName: company.name },
      })
    }
    if (state !== 'PENDING') return AppInvitationView.parse({ kind: 'CLOSED', state })
    // The Projeto deleted or marked since the invitation: it gives nothing now (D17).
    if (app === undefined) return AppInvitationView.parse({ kind: 'CLOSED', state: 'CANCELED' })
    const details = {
      company,
      app: { projectName: app.projectName },
      inviterName: await inviterNameOf(deps, tx, row.inviterId),
      expiresAt: row.expiresAt.toISOString(),
      revision: row.revision,
    }
    if (person !== undefined) return AppInvitationView.parse({ kind: 'INVITED', ...details })
    const known = await deps.identity.personIdOfAddress(tx, row.email)
    return AppInvitationView.parse({
      kind: known === undefined ? 'NEW' : 'HAS_PASSWORD',
      email: row.email,
      ...details,
    })
  })
}

/** The invitation of the link, locked with its company and still open at the revision the reader saw. */
async function lockedOpen(deps: AccessDeps, tx: CommandTx, input: OfLink & { revision: number }) {
  const first = await linkRow(tx, input.invitationId)
  if (input.person !== undefined && first.email !== input.person.email.toLowerCase()) {
    throw new Failure('NOT_FOUND', { details: { reason: 'OUTSIDER' } })
  }
  await deps.identity.lockCompany(tx, first.companyId)
  // A deletion of the company that committed while this waited on its lock leaves no row.
  const row = await linkRow(tx, input.invitationId)
  return row
}

function checkOpen(row: z.infer<typeof LinkRow>, revision: number): void {
  if (row.status !== 'pending' || !row.live) throw new Failure('INVITATION_CLOSED')
  if (row.revision !== revision) throw new Failure('INVITATION_STALE')
}

function advance(tx: CommandTx, invitationId: InvitationId, status?: 'accepted' | 'rejected') {
  return tx
    .update(appInvitation)
    .set({
      ...(status === undefined ? {} : { status }),
      revision: sql`${appInvitation.revision} + 1`,
    })
    .where(eq(appInvitation.id, invitationId))
}

/**
 * Creates the password of a person with no account, from the invitation's link, and signs them in.
 * The person is made by the library outside this transaction, so the link is checked first and its
 * revision advances after: a second use of the same revision is refused.
 */
function createAppInvitationPassword(deps: AccessDeps) {
  return async (
    input: OfLink & { revision: number; name: string; password: string; headers: Headers },
  ) => {
    const open = await deps.database.command(linkScope(input), async (tx) => {
      const row = await lockedOpen(deps, tx, input)
      checkOpen(row, input.revision)
      return row
    })
    const made = await deps.identity.createPersonWithPassword({
      email: open.email,
      name: input.name,
      password: input.password,
      headers: input.headers,
    })
    await deps.database.command(linkScope(input), (tx) => advance(tx, input.invitationId))
    return made.cookies
  }
}

/** Declines by the link: the first answers true, a repeat false, and a closed one is refused. */
function declineAppInvitationCommand(deps: AccessDeps) {
  return (input: OfLink & { revision: number }) =>
    deps.database.command(linkScope(input), async (tx) => {
      const row = await lockedOpen(deps, tx, input)
      if (row.status === 'rejected') return false
      checkOpen(row, input.revision)
      await advance(tx, input.invitationId, 'rejected')
      return true
    })
}

/**
 * Accepts the invitation: the access row and the `accepted` in one transaction (D22), and no place
 * in the company. A repeat finds the row and gives the same app; a Projeto deleted or marked since
 * gives nothing.
 */
function acceptAppInvitationCommand(deps: AccessDeps) {
  return (input: {
    person: Person
    sessionToken: string
    invitationId: InvitationId
    revision: number
  }) =>
    deps.database.command(linkScope(input), async (tx) => {
      const row = await lockedOpen(deps, tx, input)
      await deps.identity.holdSession(tx, {
        sessionToken: input.sessionToken,
        personId: input.person.id,
      })
      const ids = { companyId: row.companyId, projectId: row.projectId }
      const found = await appOf(deps, tx, ids)
      if (found === undefined) throw new Failure('INVITATION_CLOSED')
      const company = await deps.identity.companyOf(tx, row.companyId)
      const app: AppEntry = { ...found, companyName: company.name }
      const personId = input.person.id
      if (row.status === 'accepted' && (await uses(tx, { projectId: row.projectId, personId }))) {
        return { company, app, accepted: false, projectId: row.projectId }
      }
      checkOpen(row, input.revision)
      await tx.insert(appAccess).values({ ...ids, personId, role: row.role })
      await advance(tx, input.invitationId, 'accepted')
      return { company, app, accepted: true, projectId: row.projectId }
    })
}

/** The e-mail's mark for an app invitation: the provider answered it, so no replay sends it again. */
export async function markAppInvitationMailed(
  tx: CommandTx,
  sent: { id: InvitationId; revision: number },
): Promise<void> {
  await tx
    .update(appInvitation)
    .set({ mailedAt: sql`statement_timestamp()` })
    .where(
      and(
        eq(appInvitation.id, sent.id),
        eq(appInvitation.revision, sent.revision),
        isNull(appInvitation.mailedAt),
      ),
    )
}

/** The link's steps, handed to identity's routes at the company invitation's addresses. */
export function appInvitationLinkOf(deps: AccessDeps): AppInvitationLink {
  return Object.freeze({
    owns: (invitationId: InvitationId) => ownsAppInvitation(deps, invitationId),
    read: (input: OfLink) => readAppInvitation(deps, input),
    createPassword: createAppInvitationPassword(deps),
    decline: declineAppInvitationCommand(deps),
    accept: acceptAppInvitationCommand(deps),
  })
}
