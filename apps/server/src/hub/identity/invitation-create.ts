import type { CompanyId, Email, Person, Role } from '@conexus/hub-api'
import { CAPACITY, createInvitation, InvitationId } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, Database } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { CompanyProof } from './admission.ts'
import { admitCompany } from './admission.ts'
import type { Auth, LibraryCommand } from './auth.ts'
import { organizationAdapter, storedAddress } from './auth.ts'
import { refusedAs } from './auth-refusals.ts'
import { companyById } from './companies.ts'
import { checkRoleExists, roleLabelOf } from './company-roles.ts'
import {
  ADDRESS,
  cancelThrough,
  checkOwnerInvitation,
  checkPace,
  companyScope,
  INVITATION_REFUSALS,
  inviterOf,
  LIVE,
  lockedInviter,
  PendingRow,
  pending,
  Status,
} from './invitations.ts'
import { lockCompany } from './member-doors.ts'
import type { ProjectApps } from './project-apps.ts'
import { invitation } from './tables.ts'

const Replacement = createInvitation.input.body.shape.replaces.unwrap()
const AttemptRow = PendingRow.and(
  z.object({
    unmailed: z.boolean(),
    status: Status,
    live: z.boolean(),
    replaces: Replacement.nullable(),
  }),
)
const OpenRow = PendingRow.and(z.object({ live: z.boolean() }))

type Invite = {
  person: Person
  headers: Headers
  companyId: CompanyId
  email: Email
  attemptKey: string
}
/** An invitation into the company; `replaces` names the expired one it renews (4.1 decision B). */
type CompanyInvite = Invite & { role: Role; replaces?: z.infer<typeof Replacement> }

async function attemptOf(tx: CommandTx, admitted: CompanyProof, attemptKey: string) {
  const [same] = await tx
    .select({
      ...pending,
      status: invitation.status,
      live: sql<boolean>`${LIVE}`,
      replaces: invitation.replaces,
      unmailed: sql<boolean>`${invitation.status} = 'pending' and ${invitation.mailedAt} is null
        and ${LIVE}`,
    })
    .from(invitation)
    .where(
      and(eq(invitation.organizationId, admitted.companyId), eq(invitation.attemptKey, attemptKey)),
    )
  return AttemptRow.optional().parse(same)
}

/**
 * Room for one more open invitation: the limit and the pace guard the e-mail the Hub sends. The
 * address's own, about to be replaced, does not count.
 */
async function checkRoom(tx: CommandTx, admitted: CompanyProof, email: string) {
  const live = await tx.$count(
    invitation,
    and(
      eq(invitation.organizationId, admitted.companyId),
      eq(invitation.status, 'pending'),
      sql`${ADDRESS} <> ${email}`,
      LIVE,
    ),
  )
  if (live >= CAPACITY.openInvitations) throw new Failure('INVITATIONS_FULL')
}

/**
 * The address's open invitation, by the unique index and with no clock: an expired one the plugin no
 * longer sees still holds the index, so it is canceled too (D15).
 */
async function openOf(tx: CommandTx, admitted: CompanyProof, email: string) {
  const [open] = await tx
    .select({ ...pending, live: sql<boolean>`${LIVE}` })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, admitted.companyId),
        sql`${ADDRESS} = ${email}`,
        eq(invitation.status, 'pending'),
      ),
    )
  return OpenRow.optional().parse(open)
}

async function createdOf(
  tx: CommandTx,
  input: { admitted: CompanyProof; person: Person; invitationId: InvitationId },
) {
  const { admitted, invitationId } = input
  const [found] = await tx.select(pending).from(invitation).where(eq(invitation.id, invitationId))
  const row = PendingRow.optional().parse(found)
  if (row === undefined) {
    throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'invitation not read' } })
  }
  const companyName = (await companyById(tx, admitted.companyId)).name
  const inviter = inviterOf(admitted, input.person)
  const sent = { ...row, expiresAt: row.expiresAt.toISOString() }
  const roleLabel = await roleLabelOf(tx, { companyId: admitted.companyId, role: row.role })
  return {
    row,
    mail: { sent, companyName, inviter, gives: { kind: 'COMPANY', roleLabel } as const },
  }
}

type Open = {
  admitted: CompanyProof
  headers: Headers
  invitationId: InvitationId
  superseded: boolean
}

/** Cancels the address's open invitation; a replacement also marks it superseded (4.1 decision B). */
async function cancelOpen(auth: Auth, tx: CommandTx, input: Open) {
  const { invitationId, superseded } = input
  await cancelThrough(auth, input)
  await tx
    .update(invitation)
    .set({
      revision: sql`${invitation.revision} + 1`,
      ...(superseded ? { supersededAt: sql`statement_timestamp()` } : {}),
    })
    .where(eq(invitation.id, invitationId))
}

/**
 * Writes the invitation: a member's into the company through the plugin's endpoint, which owns the
 * roles and the member check (K21r, K23); the owner's, by the operator who is no member, through its
 * adapter (docs/reference/boundaries.md).
 */
async function written(
  auth: Auth,
  input: { admitted: CompanyProof; invite: Inviting; email: string },
) {
  const { admitted, invite, email } = input
  const { attemptKey, role } = invite
  const organizationId = admitted.companyId
  if (admitted.kind === 'MEMBER') {
    const body = { email, role, organizationId, attemptKey }
    return refusedAs(
      () => auth.api.createInvitation({ headers: invite.headers, body }),
      INVITATION_REFUSALS,
    )
  }
  const adapter = await organizationAdapter(auth)
  const row = { email, organizationId, teamIds: [], attemptKey, role }
  return adapter.createInvitation({ invitation: row, user: admitted.inviter })
}

/** What the company's refusals need before the write, under the company's lock. */
async function checkInvited(tx: CommandTx, input: { admitted: CompanyProof; invite: Inviting }) {
  const { admitted, invite } = input
  if (admitted.kind === 'COMPANY_OPERATOR') {
    await checkOwnerInvitation(tx, { admitted, email: invite.email, role: invite.role })
  } else {
    await checkRoleExists(tx, { companyId: admitted.companyId, role: invite.role })
  }
}

/** Who may send it: into the company, `invite`. */
async function admittedInviter(tx: CommandTx, input: Inviting): Promise<CompanyProof> {
  const personId = input.person.id
  const admitted = await admitCompany({
    tx,
    personId,
    companyId: input.companyId,
    action: 'invite',
  })
  // The operator's admission already holds the row.
  if (admitted.kind === 'MEMBER') await lockedInviter(tx, personId)
  return admitted
}

/** A repeated attempt key answers its invitation only for the same request, still open. */
function checkReplay(same: z.infer<typeof AttemptRow>, input: Inviting, email: string): void {
  if (
    same.email !== email ||
    same.role !== input.role ||
    same.replaces?.id !== input.replaces?.id ||
    same.replaces?.revision !== input.replaces?.revision
  ) {
    throw new Failure('IDEMPOTENCY_CONFLICT')
  }
  if (same.status !== 'pending' || !same.live) throw new Failure('INVITATION_CLOSED')
}

/**
 * Cancels the address's open invitation the new one takes the place of; a renewal names the
 * expired one it replaces, and any other open one makes it stale.
 */
async function replaceOpen(
  auth: Auth,
  tx: CommandTx,
  args: { admitted: CompanyProof; input: Inviting; email: string },
) {
  const { admitted, input } = args
  const open = await openOf(tx, admitted, args.email)
  const { replaces } = input
  if (
    replaces !== undefined &&
    (open === undefined ||
      open.id !== replaces.id ||
      open.live ||
      open.revision !== replaces.revision ||
      open.role !== input.role)
  )
    throw new Failure('INVITATION_STALE')
  if (open === undefined) return
  const { headers } = input
  const superseded = replaces !== undefined
  await cancelOpen(auth, tx, { admitted, headers, invitationId: open.id, superseded })
}

type Inviting = CompanyInvite

type InviteDeps = {
  auth: Auth
  database: Database
  libraryCommand: LibraryCommand
  apps: ProjectApps
}

/**
 * Invites an e-mail into the company. The Hub owns the count of open invitations and the pace of
 * each person, under the company's lock, and the operator's one owner at a time; the plugin writes
 * the row. The address's open app invitations are canceled first (step 18, I); `canceled` names
 * their Projetos.
 */
export function createInvitationCommand(deps: InviteDeps) {
  return (input: Inviting) =>
    deps.libraryCommand(companyScope(input), async (tx) => {
      const email = storedAddress(input.email)
      await lockCompany(tx, input.companyId)
      const admitted = await admittedInviter(tx, input)
      const made = { admitted, person: input.person }
      const same = await attemptOf(tx, admitted, input.attemptKey)
      if (same !== undefined) {
        checkReplay(same, input, email)
        const replayed = await createdOf(tx, { ...made, invitationId: same.id })
        // Committed but never answered by the provider, as when the Hub stopped before the send:
        // the replay sends it again, so delivery is at least once (C64).
        const mail = same.unmailed ? replayed.mail : undefined
        return { row: replayed.row, mail, created: false, canceled: [] }
      }
      await checkInvited(tx, { admitted, invite: input })
      await checkRoom(tx, admitted, email)
      await replaceOpen(deps.auth, tx, { admitted, input, email })
      const canceled = await deps.apps.cancelOpenAppInvitations(tx, {
        companyId: input.companyId,
        email,
      })
      await checkPace(deps.database, tx, input.person.id)
      const created = await written(deps.auth, { admitted, invite: input, email })
      if (input.replaces !== undefined)
        await tx
          .update(invitation)
          .set({ replaces: input.replaces })
          .where(eq(invitation.id, created.id))
      const invitationId = InvitationId.parse(created.id)
      return { ...(await createdOf(tx, { ...made, invitationId })), created: true, canceled }
    })
}
