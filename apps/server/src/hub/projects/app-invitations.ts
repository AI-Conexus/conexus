import { generateId } from '@better-auth/core/utils/id'
import { RoleName } from '@conexus/app-contract'
import type {
  AppAccessInvitation,
  AppEntry,
  CompanyId,
  InvitationId,
  OfProject,
  Person,
  PersonId,
  ProjectId,
} from '@conexus/hub-api'
import {
  AppInvitationView,
  CAPACITY,
  CompanyId as CompanyIdSchema,
  Email,
  InvitationId as InvitationIdSchema,
  PersonId as PersonIdSchema,
  ProjectId as ProjectIdSchema,
} from '@conexus/hub-api'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, ReadTx, Scope } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { INVITATION_PACE, invitationExpiry } from '../identity/public.ts'
import { ADDRESS, LIVE } from './app-invitation-rows.ts'
import type { AccessDeps } from './app-access.ts'
import {
  appOf,
  declared,
  liveProject,
  MANAGER_ORDER,
  publishedRoles,
  uses,
  whoOf,
} from './app-access.ts'
import { appAccess, appInvitation } from './tables.ts'

const Status = z.enum(['pending', 'accepted', 'rejected', 'canceled'])
const Row = z.object({
  id: InvitationIdSchema,
  email: Email,
  projectId: ProjectIdSchema,
  role: RoleName.nullable(),
  expiresAt: z.date(),
  revision: z.number().int().nonnegative(),
})
const columns = {
  id: appInvitation.id,
  email: appInvitation.email,
  projectId: appInvitation.projectId,
  role: appInvitation.role,
  expiresAt: appInvitation.expiresAt,
  revision: appInvitation.revision,
}
const AttemptRow = Row.extend({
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

/** The address of a member of the company is no one to invite: a member uses every app (E1). */
async function checkNotMember(deps: AccessDeps, tx: ReadTx, ids: OfProject, address: string) {
  const members = await deps.identity.companyMembersOf(tx, ids.companyId)
  if (members.some((one) => one.email.toLowerCase() === address)) {
    throw new Failure('APP_ACCESS_MEMBER')
  }
}

/** What the app refuses before the write: an unpublished app, a role it does not declare, a person already using it. */
async function checkApp(deps: AccessDeps, tx: ReadTx, input: AppInvite, address: string) {
  await liveProject(tx, input)
  const roles = await publishedRoles(deps, tx, input.projectId)
  if (!declared(roles, input.role)) throw new Failure('APP_ROLE_UNKNOWN')
  const personId = await deps.identity.personIdOfAddress(tx, address)
  if (personId !== undefined && (await uses(tx, { projectId: input.projectId, personId }))) {
    throw new Failure('APP_ACCESS_EXISTS')
  }
}

/** Room for one more open invitation, and the pace of the person in this company. */
async function checkRoom(tx: CommandTx, input: AppInvite, address: string) {
  const open = await tx.$count(
    appInvitation,
    and(
      eq(appInvitation.companyId, input.companyId),
      eq(appInvitation.status, 'pending'),
      sql`(${ADDRESS}, ${appInvitation.projectId}) <> (${address}, ${input.projectId})`,
      LIVE,
    ),
  )
  if (open >= CAPACITY.openInvitations) throw new Failure('INVITATIONS_FULL')
  const recent = await tx.$count(
    appInvitation,
    and(
      eq(appInvitation.companyId, input.companyId),
      eq(appInvitation.inviterId, input.person.id),
      sql`${appInvitation.createdAt} > statement_timestamp() - ${INVITATION_PACE.window}`,
    ),
  )
  if (recent >= INVITATION_PACE.most) throw new Failure('INVITATIONS_EXCEEDED')
}

async function givenOf(deps: AccessDeps, tx: ReadTx, row: z.infer<typeof Row>, ids: CompanyIds) {
  const app = await appOf(deps, tx, { companyId: ids.companyId, projectId: row.projectId })
  if (app === undefined) throw new Failure('INVITATION_CLOSED')
  return app
}
type CompanyIds = { companyId: CompanyId }

async function mailOf(
  deps: AccessDeps,
  tx: CommandTx,
  input: { by: Person; companyId: CompanyId; row: z.infer<typeof Row> },
) {
  const { row, companyId } = input
  const app = await givenOf(deps, tx, row, { companyId })
  const company = await deps.identity.companyOf(tx, companyId)
  return {
    sent: { ...row, expiresAt: row.expiresAt.toISOString() },
    companyName: company.name,
    inviter: { kind: 'MEMBER', name: input.by.name } as const,
    gives: { kind: 'APP', appName: app.projectName } as const,
  }
}

/**
 * Invites an e-mail from outside the company to use a Projeto's app. The company's lock and the
 * capability to manage who uses its apps come first, as for every change; the open invitation of
 * the same address and Projeto is replaced. The e-mail leaves after the commit (step 18, I).
 */
export function inviteToAppCommand(deps: AccessDeps) {
  return (input: AppInvite) =>
    deps.identity.commandAs(
      whoOf(input),
      'manageAppAccess',
      async (tx) => {
        const address = input.email.toLowerCase()
        const [same] = await tx
          .select({
            ...columns,
            status: appInvitation.status,
            live: sql<boolean>`${LIVE}`,
            unmailed: sql<boolean>`${appInvitation.status} = 'pending'
              and ${appInvitation.mailedAt} is null and ${LIVE}`,
          })
          .from(appInvitation)
          .where(
            and(
              eq(appInvitation.companyId, input.companyId),
              eq(appInvitation.attemptKey, input.attemptKey),
            ),
          )
        const found = AttemptRow.optional().parse(same)
        if (found !== undefined) {
          if (
            found.email !== address ||
            found.projectId !== input.projectId ||
            found.role !== input.role
          ) {
            throw new Failure('IDEMPOTENCY_CONFLICT')
          }
          if (found.status !== 'pending' || !found.live) throw new Failure('INVITATION_CLOSED')
          const mail = found.unmailed
            ? await mailOf(deps, tx, { by: input.person, companyId: input.companyId, row: found })
            : undefined
          return { row: found, mail, created: false }
        }
        await checkNotMember(deps, tx, input, address)
        await checkApp(deps, tx, input, address)
        await checkRoom(tx, input, address)
        await tx
          .update(appInvitation)
          .set({ status: 'canceled', revision: sql`${appInvitation.revision} + 1` })
          .where(
            and(
              eq(appInvitation.companyId, input.companyId),
              eq(appInvitation.projectId, input.projectId),
              sql`${ADDRESS} = ${address}`,
              eq(appInvitation.status, 'pending'),
            ),
          )
        const [made] = await tx
          .insert(appInvitation)
          .values({
            id: generateId(32),
            companyId: input.companyId,
            projectId: input.projectId,
            email: address,
            role: input.role,
            status: 'pending',
            expiresAt: invitationExpiry(),
            inviterId: input.person.id,
            attemptKey: input.attemptKey,
          })
          .returning(columns)
        const row = Row.parse(made)
        const mail = await mailOf(deps, tx, { by: input.person, companyId: input.companyId, row })
        return { row, mail, created: true }
      },
      MANAGER_ORDER,
    )
}

/** Cancels an app's open invitation: a repeat answers as the first, an accepted one is not found. */
export function cancelAppInvitationCommand(deps: AccessDeps) {
  return (input: OfProject & { person: Person; invitationId: InvitationId }) =>
    deps.identity.commandAs(
      whoOf(input),
      'manageAppAccess',
      async (tx) => {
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

/**
 * The invitation its link names, as the person who opens it reads it: the app, the company's name
 * and who invited, never a place in the company. Another person's session sees only its own address.
 */
export function readAppInvitation(deps: AccessDeps, input: OfLink) {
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
export function createAppInvitationPassword(deps: AccessDeps) {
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
export function declineAppInvitationCommand(deps: AccessDeps) {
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
export function acceptAppInvitationCommand(deps: AccessDeps) {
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
