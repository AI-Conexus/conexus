import assert from 'node:assert/strict'
import { codeOf } from '../../platform/identity/test-library.ts'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { call } from '../../testing/test-hub.ts'
import type { appCompany } from './test-app-company.ts'

export const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }
export const EDU = { name: 'Edu Melo', email: 'edu@example.test' }
export const ENTRY = {
  origin: TEST_ORIGIN,
  'content-type': 'application/json',
  'cf-connecting-ip': '203.0.113.9',
}

export type AppCompany = Awaited<ReturnType<typeof appCompany>>

export function refused(response: { statusCode: number; json(): unknown }) {
  return [response.statusCode, codeOf(response)]
}

export async function invited(
  c: AppCompany,
  email: string,
  role: string | null = 'vendedor',
  at?: string,
) {
  const made = await c.invite(c.ana, email, role, undefined, at)
  assert.equal(made.statusCode, 201, made.body)
  return String(Object(made.json()).invitation.id)
}

export function accept(hub: Hub, person: Person, invitationId: string, revision = 0) {
  return call(hub, person, 'PUT', `/api/invitations/${invitationId}/acceptance`, { revision })
}

export async function link(hub: Hub, person: Person | undefined, invitationId: string) {
  const read = await hub.app.inject({
    method: 'GET',
    url: `/api/invitations/${invitationId}`,
    headers: person ? { cookie: person.cookie } : {},
  })
  assert.equal(read.statusCode, 200, read.body)
  return Object(read.json()).invitation
}

export function createdPassword(hub: Hub, name: string, invitationId: string, revision = 0) {
  return hub.app.inject({
    method: 'PUT',
    url: `/api/invitations/${invitationId}/password`,
    headers: ENTRY,
    payload: JSON.stringify({ name, password: 'senha-nova-1', revision }),
  })
}

export function count(hub: Hub, from: string) {
  return hub.test.asOwner(`select count(*)::int as n from ${from}`)
}
