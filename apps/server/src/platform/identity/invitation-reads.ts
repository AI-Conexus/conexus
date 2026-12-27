import type { Person, PersonId } from '@conexus/contracts'
import {
  CompanyId,
  InvitationId,
  InvitationView,
  ListedInvitation,
  PAGE_SIZE,
} from '@conexus/contracts'
import { and, asc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import { INSTALLATION_ADMINISTRATOR } from './admission.ts'
import { storedAddress } from './auth.ts'
import {
  admitInvitingOperator,
  LIVE,
  PendingRow,
  pending,
  pendingOf,
  Status,
} from './invitations.ts'
import { CONEXUS } from './messages.ts'
import { account, company, invitation, member, user } from './schema.ts'

const ListedRow = PendingRow.extend({ live: z.boolean() })
const ReceivedRow = PendingRow.and(
  z.object({
    live: z.boolean(),
    status: Status,
    companyId: CompanyId,
    companyName: z.string(),
    inviterName: z.string(),
    inviterIsOperator: z.boolean(),
    firstOwner: z.boolean(),
    hasPassword: z.boolean(),
    joined: z.boolean(),
    superseded: z.boolean(),
  }),
)
/** The operator's list of a company's open invitations; a member's list is the library's (U4). */
export function readInvitations(
  database: Database,
  input: { personId: PersonId; companyId: CompanyId },
  page: string | undefined,
) {
  return database.read({ kind: 'COMPANY', ...input }, async (tx) => {
    const admitted = await admitInvitingOperator(tx, { ...input, action: 'readInvitations' })
    const key = pageKey(page, InvitationId)
    const rows = await tx
      .select({ ...pending, live: sql<boolean>`${LIVE}` })
      .from(invitation)
      .where(
        and(
          eq(invitation.organizationId, admitted.companyId),
          eq(invitation.status, 'pending'),
          after(sql`(${invitation.createdAt}, ${invitation.id})`, key, (id) =>
            tx
              .select({ createdAt: invitation.createdAt, id: invitation.id })
              .from(invitation)
              .where(and(eq(invitation.id, id), eq(invitation.organizationId, admitted.companyId))),
          ),
        ),
      )
      .orderBy(asc(invitation.createdAt), asc(invitation.id))
      .limit(PAGE_SIZE + 1)
    const parsed = rows.map((row) => ListedRow.parse(row))
    const listed = pageOf(parsed, (row) => row.id)
    return {
      invitations: listed.rows.map((row) =>
        ListedInvitation.parse({ ...pendingOf(row), state: stateOf('pending', row.live) }),
      ),
      next: listed.next,
    }
  })
}

export function stateOf(status: z.infer<typeof Status>, live: boolean) {
  switch (status) {
    case 'accepted':
      return 'ACCEPTED'
    case 'canceled':
      return 'CANCELED'
    case 'rejected':
      return 'DECLINED'
    case 'pending':
      return live ? 'PENDING' : 'EXPIRED'
    default:
      return status satisfies never
  }
}

type Received = z.infer<typeof ReceivedRow>

async function receivedRow(tx: ReadTx, person: Person | undefined, invitationId: InvitationId) {
  const [found] = await tx
    .select({
      ...pending,
      hasPassword: sql<boolean>`exists (select 1 from ${account}
        inner join ${user} on ${user.id} = ${account.userId}
        where lower(${user.email}) = lower(${invitation.email})
        and ${account.providerId} = 'credential' and ${account.password} is not null)`,
      joined: sql<boolean>`exists (select 1 from ${member}
        where ${member.organizationId} = ${invitation.organizationId}
        and ${member.userId} = ${person?.id ?? ''})`,
      status: invitation.status,
      superseded: sql<boolean>`${invitation.supersededAt} is not null`,
      live: sql<boolean>`${LIVE}`,
      companyId: company.id,
      companyName: company.name,
      inviterName: user.name,
      inviterIsOperator: sql<boolean>`coalesce(${user.role} = ${INSTALLATION_ADMINISTRATOR}, false)`,
      firstOwner: sql<boolean>`not exists (select 1 from ${member}
        where ${member.organizationId} = ${invitation.organizationId})`,
    })
    .from(invitation)
    .innerJoin(company, eq(invitation.organizationId, company.id))
    .innerJoin(user, eq(invitation.inviterId, user.id))
    .where(eq(invitation.id, invitationId))
  const row = ReceivedRow.optional().parse(found)
  if (row === undefined) throw new Failure('NOT_FOUND')
  return row
}

function viewOf(row: Received, person: Person | undefined) {
  const targetCompany = { id: row.companyId, name: row.companyName }
  if (row.status === 'accepted' && person !== undefined && row.joined) {
    return InvitationView.parse({ kind: 'JOINED', company: targetCompany })
  }
  const state = row.superseded ? 'EXPIRED' : stateOf(row.status, row.live)
  if (state !== 'PENDING') return InvitationView.parse({ kind: 'CLOSED', state })
  const details = {
    company: targetCompany,
    role: row.role,
    // The Operations Central invites as Conexus, where no one is a member yet and after (steps 4.2, 6).
    inviterName: row.inviterIsOperator ? CONEXUS : row.inviterName,
    firstOwner: row.firstOwner,
    expiresAt: row.expiresAt.toISOString(),
  }
  if (person !== undefined) return InvitationView.parse({ kind: 'INVITED', ...details })
  return InvitationView.parse({
    kind: row.hasPassword ? 'HAS_PASSWORD' : 'NEW',
    email: row.email,
    ...details,
  })
}

/** The invitation its link names, as the person who opens it reads it. */
export function readReceived(
  database: Database,
  person: Person | undefined,
  invitationId: InvitationId,
) {
  const scope = { kind: 'INVITATION', invitationId, personId: person?.id ?? null } as const
  return database.read(scope, async (tx) => {
    const row = await receivedRow(tx, person, invitationId)
    if (person !== undefined && row.email !== storedAddress(person.email)) {
      return InvitationView.parse({ kind: 'OTHER', signedInAs: person.email })
    }
    return viewOf(row, person)
  })
}
