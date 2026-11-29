import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { CompanyId } from '@conexus/hub-api'
import type { TestDatabase } from '../../platform/test-database.ts'
import { WRITE_HEADERS } from '../../platform/test-database.ts'
import { seededRoles } from './company-roles.ts'
import type { Hub, MailHub, Person, Who } from './test-hub.ts'
import { ANA_OWNER, hubWithMail, INVITEE, id, personOn } from './test-hub.ts'
import { TEST_ROLES } from './test-kit.ts'

export const INVITE_MEMBER = '/api/auth/organization/invite-member'
export const ACCEPT_INVITATION = '/api/auth/organization/accept-invitation'
export const CANCEL_INVITATION = '/api/auth/organization/cancel-invitation'
export const LIST_INVITATIONS = '/api/auth/organization/list-invitations'
export const REMOVE_MEMBER = '/api/auth/organization/remove-member'
export const UPDATE_MEMBER_ROLE = '/api/auth/organization/update-member-role'
export const LEAVE = '/api/auth/organization/leave'
export const LIST_MEMBERS = '/api/auth/organization/list-members'
export const LIST_ROLES = '/api/auth/organization/list-roles'
export const CREATE_ROLE = '/api/auth/organization/create-role'
export const UPDATE_ROLE = '/api/auth/organization/update-role'
export const DELETE_ROLE = '/api/auth/organization/delete-role'
export const INVITATION_PASSWORD = '/api/auth/invitation/password'
export const INVITATION_DECLINE = '/api/auth/invitation/decline'

/**
 * A request to the library's own endpoints as a person: from a fresh address unless `address` says,
 * so the limiter counts only what a test sends from one.
 */
export function libraryCall(
  hub: Hub,
  person: Person | undefined,
  input: { method: 'GET' | 'POST'; url: string; body?: unknown; address?: string },
) {
  const address = input.address ?? `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  return hub.app.inject({
    method: input.method,
    url: input.url,
    headers: {
      ...WRITE_HEADERS,
      'cf-connecting-ip': address,
      ...(person === undefined ? {} : { cookie: person.cookie }),
    },
    ...(input.method === 'POST' ? { payload: JSON.stringify(input.body ?? {}) } : {}),
  })
}

/** The person invites into the company through the library's endpoint; the answer is its row. */
export function inviteMember(
  hub: Hub,
  person: Person,
  body: { email: string; role: string; organizationId: string; resend?: boolean },
  address?: string,
) {
  return libraryCall(hub, person, { method: 'POST', url: INVITE_MEMBER, body, address })
}

/** The library does not wait for the e-mail, so a test waits until the mail server holds `count`. */
export async function mailed(hub: MailHub, count = 1) {
  for (let waited = 0; hub.mail.sent.length < count && waited < 5_000; waited += 20) {
    await setTimeout(20)
  }
  return hub.mail.sent
}

export function acceptInvitation(hub: Hub, person: Person, invitationId: string) {
  return libraryCall(hub, person, {
    method: 'POST',
    url: ACCEPT_INVITATION,
    body: { invitationId },
  })
}

export function codeOf(response: { json(): unknown }): unknown {
  return Object(response.json()).code
}

/**
 * A company as its rows, with `ownerId` its owner: since step 4.2 only the Operations Central
 * creates one, and it is born with no member. Its owner has chosen a nickname, unless `nickname`
 * says `null`.
 */
export async function plantCompany(
  test: TestDatabase,
  ownerId: string,
  name = 'Empresa Teste',
  nickname?: string | null,
) {
  const companyId = id()
  await test.asOwner(
    `insert into auth.company (id, name, slug, created_at, attempt_key, nickname)
      values ($1, $2, $1, now(), $1, $3)`,
    [companyId, name, nickname === undefined ? `empresa-${companyId.slice(0, 8)}` : nickname],
  )
  await test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at)
      values ($1, $2, $3, 'owner', now())`,
    [id(), companyId, ownerId],
  )
  for (const row of seededRoles(TEST_ROLES, CompanyId.parse(companyId))) {
    await test.asOwner(
      `insert into auth.organization_role (id, company_id, role, permission, label, created_at)
        values ($1, $2, $3, $4, $5, now())`,
      [row.id, companyId, row.role, row.permission, row.label],
    )
  }
  return companyId
}

/** A person with a password who is a member of the company at the role, planted as `plantCompany` is. */
export async function memberOn(hub: Hub, companyId: string, who: Who, role: string) {
  const person = await personOn(hub, who)
  await hub.test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at)
      values ($1, $2, $3, $4, now())`,
    [id(), companyId, person.id, role],
  )
  return person
}

/**
 * Ana owns Empresa Teste, as a person and not the operator, who is never a member (step 4.2);
 * `invite` has her invite as an administrator.
 */
export async function companyOn(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  async function invite(email = INVITEE): Promise<string> {
    const body = { email, role: 'admin', organizationId: companyId }
    const response = await inviteMember(hub, ana, body)
    assert.equal(response.statusCode, 200, response.body)
    return String(Object(response.json()).id)
  }
  return { hub, ana, companyId, invite }
}

/** The library's id of the person's membership in the company: the endpoints of members name it. */
export async function memberIdOf(hub: Hub, companyId: string, personId: string): Promise<string> {
  const rows = await hub.test.asOwner(
    'select id from auth.member where company_id = $1 and user_id = $2',
    [companyId, personId],
  )
  return String(Object(rows[0]).id ?? id())
}

/** The person takes another out of the company through the library's endpoint, as the screen does. */
export async function removeMemberOf(hub: Hub, actor: Person, companyId: string, personId: string) {
  return libraryCall(hub, actor, {
    method: 'POST',
    url: REMOVE_MEMBER,
    body: {
      memberIdOrEmail: await memberIdOf(hub, companyId, personId),
      organizationId: companyId,
    },
  })
}

/** The person creates a role through the library's endpoint with what the screen sends: the label and the connectors' statements. */
export function createRoleOf(
  hub: Hub,
  person: Person,
  companyId: string,
  input: { label: string; connectors: Record<string, readonly string[]> },
) {
  const permission = Object.fromEntries(
    Object.entries(input.connectors).map(([key, operations]) => [
      `connector_${key}`,
      [...operations],
    ]),
  )
  return libraryCall(hub, person, {
    method: 'POST',
    url: CREATE_ROLE,
    body: {
      organizationId: companyId,
      role: input.label,
      permission,
      additionalFields: { label: input.label },
    },
  })
}

/** The person changes a role's connectors through the library's endpoint. */
export function updateRoleOf(
  hub: Hub,
  person: Person,
  companyId: string,
  roleName: string,
  connectors: Record<string, readonly string[]>,
  more: Record<string, unknown> = {},
) {
  const permission = Object.fromEntries(
    Object.entries(connectors).map(([key, operations]) => [`connector_${key}`, [...operations]]),
  )
  return libraryCall(hub, person, {
    method: 'POST',
    url: UPDATE_ROLE,
    body: { organizationId: companyId, roleName, data: { permission, ...more } },
  })
}

/** The person changes another's role through the library's endpoint. */
export async function changeRoleOf(
  hub: Hub,
  actor: Person,
  companyId: string,
  personId: string,
  role: string,
) {
  return libraryCall(hub, actor, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: { memberId: await memberIdOf(hub, companyId, personId), role, organizationId: companyId },
  })
}
