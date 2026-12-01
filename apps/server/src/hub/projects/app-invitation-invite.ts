import { generateId } from '@better-auth/core/utils/id'
import type { CompanyId, OfProject, Person } from '@conexus/hub-api'
import { CAPACITY } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { MemberProof } from '../identity/public.ts'
import { INVITATION_PACE, invitationExpiry } from '../identity/public.ts'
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
import { ADDRESS, LIVE } from './app-invitation-rows.ts'
import type { AppInvite } from './app-invitations.ts'
import { AttemptRow, columns, Row } from './app-invitations.ts'
import { appInvitation } from './tables.ts'

/** The address of a member of the company is no one to invite: a member uses every app (E1). */
async function checkNotMember(deps: AccessDeps, tx: ReadTx, ids: OfProject, address: string) {
  const members = await deps.identity.companyMembersOf(tx, ids.companyId)
  if (members.some((one) => one.email.toLowerCase() === address)) {
    throw new Failure('APP_ACCESS_MEMBER')
  }
}

/** What the app refuses before the write: an unpublished app, a role it does not declare, a person already using it. */
async function checkApp(
  deps: AccessDeps,
  tx: ReadTx,
  input: AppInvite & { admitted: MemberProof },
  address: string,
) {
  await liveProject(tx, input, input.admitted)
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

async function earlierAttempt(tx: CommandTx, input: AppInvite) {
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
  return AttemptRow.optional().parse(same)
}

/** The same attempt again: the same request answers as the first, a different one is a conflict. */
async function replayed(
  deps: AccessDeps,
  tx: CommandTx,
  input: AppInvite,
  found: z.infer<typeof AttemptRow>,
) {
  if (
    found.email !== input.email.toLowerCase() ||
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

async function replacedByNew(deps: AccessDeps, tx: CommandTx, input: AppInvite, address: string) {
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
      async (tx, admitted) => {
        const found = await earlierAttempt(tx, input)
        if (found !== undefined) return replayed(deps, tx, input, found)
        const address = input.email.toLowerCase()
        await checkNotMember(deps, tx, input, address)
        await checkApp(deps, tx, { ...input, admitted }, address)
        await checkRoom(tx, input, address)
        return replacedByNew(deps, tx, input, address)
      },
      MANAGER_ORDER,
    )
}
