import type { CompanyId, Email, Person, Role } from '@conexus/hub-api'
import { createInvitation, InvitationId, ROLE_LABELS } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { recordAdmin } from '../audit/public.ts'
import type { CompanyOperatorProof } from './admission.ts'
import type { Auth, LibraryCommand } from './auth.ts'
import { organizationAdapter, storedAddress } from './auth.ts'
import { companyById } from './companies.ts'
import {
  ADDRESS,
  admitInvitingOperator,
  cancelThrough,
  checkOwnerInvitation,
  companyScope,
  LIVE,
  operatorInviter,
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

/**
 * The operator's invitation of a company's owner, one at a time; `replaces` names the expired one it
 * renews (4.1 decision B). A member's invitation is the library's own endpoint (U4).
 */
type Inviting = {
  person: Person
  companyId: CompanyId
  email: Email
  attemptKey: string
  role: Role
  replaces?: z.infer<typeof Replacement>
}

async function attemptOf(tx: CommandTx, admitted: CompanyOperatorProof, attemptKey: string) {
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
 * The address's open invitation, by the unique index and with no clock: an expired one the plugin no
 * longer sees still holds the index, so it is canceled too (D15).
 */
async function openOf(tx: CommandTx, admitted: CompanyOperatorProof, email: string) {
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
  input: { admitted: CompanyOperatorProof; invitationId: InvitationId },
) {
  const { admitted, invitationId } = input
  const [found] = await tx.select(pending).from(invitation).where(eq(invitation.id, invitationId))
  const row = PendingRow.optional().parse(found)
  if (row === undefined) {
    throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'invitation not read' } })
  }
  const companyName = (await companyById(tx, admitted.companyId)).name
  const inviter = operatorInviter(admitted)
  const sent = { ...row, expiresAt: row.expiresAt.toISOString() }
  const roleLabel = ROLE_LABELS[row.role]
  return {
    row,
    mail: { sent, companyName, inviter, gives: { kind: 'COMPANY', roleLabel } as const },
  }
}

/** Cancels the address's open invitation; a replacement also marks it superseded (4.1 decision B). */
async function cancelOpen(
  auth: Auth,
  tx: CommandTx,
  input: { invitationId: InvitationId; superseded: boolean },
) {
  const { invitationId, superseded } = input
  await cancelThrough(auth, invitationId)
  await tx
    .update(invitation)
    .set({
      revision: sql`${invitation.revision} + 1`,
      ...(superseded ? { supersededAt: sql`statement_timestamp()` } : {}),
    })
    .where(eq(invitation.id, invitationId))
}

/**
 * Writes the owner's invitation by the operator, who is no member, through the plugin's adapter
 * (docs/reference/boundaries.md).
 */
async function written(
  auth: Auth,
  input: { admitted: CompanyOperatorProof; invite: Inviting; email: string },
) {
  const { admitted, invite, email } = input
  const adapter = await organizationAdapter(auth)
  const row = {
    email,
    organizationId: admitted.companyId,
    teamIds: [],
    attemptKey: invite.attemptKey,
    role: invite.role,
  }
  return adapter.createInvitation({ invitation: row, user: admitted.inviter })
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
  args: { admitted: CompanyOperatorProof; input: Inviting; email: string },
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
  await cancelOpen(auth, tx, { invitationId: open.id, superseded: replaces !== undefined })
}

type InviteDeps = { auth: Auth; libraryCommand: LibraryCommand; apps: ProjectApps }

/**
 * Invites an e-mail as the company's owner, for the operator: one owner at a time, the plugin's
 * adapter writes the row. The address's open app invitations are canceled first (step 18, I);
 * `canceled` names their Projetos.
 */
export function createInvitationCommand(deps: InviteDeps) {
  return (input: Inviting) =>
    deps.libraryCommand(companyScope(input), async (tx) => {
      const email = storedAddress(input.email)
      await lockCompany(tx, input.companyId)
      const admitted = await admitInvitingOperator(tx, {
        personId: input.person.id,
        companyId: input.companyId,
        action: 'invite',
      })
      const same = await attemptOf(tx, admitted, input.attemptKey)
      if (same !== undefined) {
        checkReplay(same, input, email)
        const replayed = await createdOf(tx, { admitted, invitationId: same.id })
        // Committed but never answered by the provider, as when the Hub stopped before the send:
        // the replay sends it again, so delivery is at least once (C64).
        const mail = same.unmailed ? replayed.mail : undefined
        return { row: replayed.row, mail, created: false, canceled: [] }
      }
      await checkOwnerInvitation(tx, { admitted, email: input.email, role: input.role })
      await replaceOpen(deps.auth, tx, { admitted, input, email })
      const canceled = await deps.apps.cancelOpenAppInvitations(tx, {
        companyId: input.companyId,
        email,
      })
      const created = await written(deps.auth, { admitted, invite: input, email })
      if (input.replaces !== undefined)
        await tx
          .update(invitation)
          .set({ replaces: input.replaces })
          .where(eq(invitation.id, created.id))
      const invitationId = InvitationId.parse(created.id)
      await recordAdmin(
        tx,
        input.companyId,
        { personId: input.person.id, kind: 'OPERATOR' },
        { kind: 'INVITATION_CREATED', invitationId, role: input.role },
      )
      return { ...(await createdOf(tx, { admitted, invitationId })), created: true, canceled }
    })
}
