import assert from 'node:assert/strict'
import type { Hub, Person } from './test-hub.ts'
import { ANA_OWNER, BRUNO, CARLA, call, id, personOn } from './test-hub.ts'
import { memberOn, plantCompany } from './test-library.ts'

async function invitedTo(hub: Hub, companyId: string, email: string, inviterId: string) {
  const invitationId = id()
  await hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id, attempt_key)
      values ($1, $2, $3, 'member', 'pending', now() + interval '1 day', now(), $4, $1)`,
    [invitationId, companyId, email, inviterId],
  )
  return invitationId
}

export type Attack = [string, () => Promise<unknown>]
export type World = {
  hub: Hub
  ana: Person
  davi: Person
  bruno: Person
  acme: string
  beta: string
  carlaId: string
  carlaMemberId: string
  daviInvitation: string
}

function headers(person: Person) {
  return new Headers({ cookie: person.cookie })
}

function readsAndInvite({ hub, ana, beta }: World): Attack[] {
  const api = hub.auth.api
  return [
    [
      'list-members Beta',
      () => api.listMembers({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'get-full-organization Beta',
      () => api.getFullOrganization({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'list-invitations Beta',
      () => api.listInvitations({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'list-roles Beta',
      () => api.listOrgRoles({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'invite into Beta',
      () =>
        api.createInvitation({
          headers: headers(ana),
          body: { email: 'x@example.test', role: 'member', organizationId: beta },
        }),
    ],
  ]
}

function removalsAndDemotions({ hub, ana, acme, beta, carlaMemberId }: World): Attack[] {
  const api = hub.auth.api
  return [
    [
      'remove Carla naming Beta',
      () =>
        api.removeMember({
          headers: headers(ana),
          body: { memberIdOrEmail: carlaMemberId, organizationId: beta },
        }),
    ],
    [
      'remove Carla naming Acme',
      () =>
        api.removeMember({
          headers: headers(ana),
          body: { memberIdOrEmail: carlaMemberId, organizationId: acme },
        }),
    ],
    [
      'demote Carla naming Beta',
      () =>
        api.updateMemberRole({
          headers: headers(ana),
          body: { memberId: carlaMemberId, role: 'member', organizationId: beta },
        }),
    ],
    [
      'demote Carla naming Acme',
      () =>
        api.updateMemberRole({
          headers: headers(ana),
          body: { memberId: carlaMemberId, role: 'member', organizationId: acme },
        }),
    ],
  ]
}

function invitationAttacks({ hub, ana, daviInvitation }: World): Attack[] {
  const api = hub.auth.api
  return [
    [
      'cancel Beta invitation',
      () => api.cancelInvitation({ headers: headers(ana), body: { invitationId: daviInvitation } }),
    ],
    [
      'accept invitation addressed to Davi',
      () => api.acceptInvitation({ headers: headers(ana), body: { invitationId: daviInvitation } }),
    ],
    [
      'get invitation addressed to Davi',
      () => api.getInvitation({ headers: headers(ana), query: { id: daviInvitation } }),
    ],
  ]
}

function companyAttacks({ hub, ana, beta }: World): Attack[] {
  const api = hub.auth.api
  return [
    [
      'set-active Beta',
      () => api.setActiveOrganization({ headers: headers(ana), body: { organizationId: beta } }),
    ],
    [
      'create-role in Beta',
      () =>
        api.createOrgRole({
          headers: headers(ana),
          body: {
            role: 'x',
            permission: { project: ['create'] },
            organizationId: beta,
            additionalFields: { label: 'X' },
          },
        }),
    ],
    [
      'update Beta name',
      () =>
        api.updateOrganization({
          headers: headers(ana),
          body: { data: { name: 'Hacked' }, organizationId: beta },
        }),
    ],
    [
      'delete Beta',
      () => api.deleteOrganization({ headers: headers(ana), body: { organizationId: beta } }),
    ],
    [
      'has-permission in Beta',
      async () => {
        const answer = await api.hasPermission({
          headers: headers(ana),
          body: { organizationId: beta, permissions: { project: ['create'] } },
        })
        assert.equal(answer.success, false)
        throw Object.assign(new Error('refused'), { statusCode: 403 })
      },
    ],
  ]
}

function otherPeopleAttacks({ hub, ana, davi, bruno, acme, beta }: World): Attack[] {
  const api = hub.auth.api
  return [
    [
      'Davi (invited only) list-members Beta',
      () => api.listMembers({ headers: headers(davi), query: { organizationId: beta } }),
    ],
    ['admin list-users (not admin)', () => api.listUsers({ headers: headers(ana), query: {} })],
    [
      'company data of Beta',
      async () => status(await call(hub, ana, 'GET', `/api/companies/${beta}/invitations`)),
    ],
    [
      'removed Bruno reads Acme data',
      async () => status(await call(hub, bruno, 'GET', `/api/companies/${acme}/invitations`)),
    ],
  ]
}

export async function worldOn(hub: Hub): Promise<World> {
  const ana = await personOn(hub, ANA_OWNER)
  const carla = await personOn(hub, CARLA)
  const davi = await personOn(hub, { name: 'Davi', email: 'davi@example.test' })
  const acme = await plantCompany(hub.test, ana.id, 'Acme')
  const bruno = await memberOn(hub, acme, BRUNO, 'member')
  await hub.test.asOwner('delete from auth.member where user_id = $1', [bruno.id])
  const beta = await plantCompany(hub.test, carla.id, 'Beta')
  await memberOn(hub, acme, { name: 'Eva', email: 'eva@example.test' }, 'member')
  const [carlaRow] = await hub.test.asOwner('select id from auth.member where user_id = $1', [
    carla.id,
  ])
  const daviInvitation = await invitedTo(hub, beta, 'davi@example.test', carla.id)
  return {
    hub,
    ana,
    davi,
    bruno,
    acme,
    beta,
    carlaId: carla.id,
    carlaMemberId: String(Object(carlaRow).id),
    daviInvitation,
  }
}

function status(response: { statusCode: number }) {
  if (response.statusCode >= 400)
    throw Object.assign(new Error('refused'), { statusCode: response.statusCode })
  return response.statusCode
}

export function allAttacks(world: World): Attack[] {
  return [
    ...readsAndInvite(world),
    ...removalsAndDemotions(world),
    ...invitationAttacks(world),
    ...companyAttacks(world),
    ...otherPeopleAttacks(world),
  ]
}
