import type { TestContext } from 'node:test'
import type { Role } from '@conexus/contracts'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { ANA_OWNER, BRUNO, CARLA, hubWithMail, id, personOn } from '../../testing/test-hub.ts'
import { plantCompany } from './test-library.ts'

export const NAMES = {
  gil: { name: 'Gil Matos', email: 'gil@example.test' },
  davi: { name: 'Davi Costa', email: 'davi@example.test' },
  edu: { name: 'Edu Lima', email: 'edu@example.test' },
  fabi: { name: 'Fabi Reis', email: 'fabi@example.test' },
  central: { name: 'Central Conexus', email: 'central@example.test', role: 'admin' },
}

export const SEATED = ['ana', 'gil', 'bruno', 'carla', 'davi', 'edu'] as const
export type Name = (typeof SEATED)[number]
export type Roster = Partial<Record<Name, Role>>
/** Two owners, two administrators, two members. */
export const FULL: Roster = {
  ana: 'owner',
  gil: 'owner',
  bruno: 'admin',
  carla: 'admin',
  davi: 'member',
  edu: 'member',
}

/** A company of six people, an outsider and the Central's operator, each signed in. */
export async function world(t: TestContext) {
  const hub = await hubWithMail(t)
  const people = {
    ana: await personOn(hub, ANA_OWNER),
    gil: await personOn(hub, NAMES.gil),
    bruno: await personOn(hub, BRUNO),
    carla: await personOn(hub, CARLA),
    davi: await personOn(hub, NAMES.davi),
    edu: await personOn(hub, NAMES.edu),
    fabi: await personOn(hub, NAMES.fabi),
    central: await personOn(hub, NAMES.central),
  }
  const companyId = await plantCompany(hub.test, people.ana.id)
  async function seat(roster: Roster = FULL) {
    await hub.test.asOwner('delete from auth.member where company_id = $1', [companyId])
    for (const name of SEATED) {
      const role = roster[name]
      if (role === undefined) continue
      await hub.test.asOwner(
        `insert into auth.member (id, company_id, user_id, role, created_at)
          values ($1, $2, $3, $4, now())`,
        [id(), companyId, people[name].id, role],
      )
    }
  }
  await seat()
  const base = `/api/companies/${companyId}`
  return { hub, people, companyId, seat, base }
}
export type World = Awaited<ReturnType<typeof world>>

export function act(
  hub: Hub,
  person: Person,
  method: 'GET' | 'PUT' | 'DELETE',
  url: string,
  body?: unknown,
) {
  return hub.app.inject({
    method,
    url,
    headers: {
      origin: TEST_ORIGIN,
      cookie: person.cookie,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  })
}

export function remove(w: World, actor: Person, target: Person, companyId = w.companyId) {
  return act(w.hub, actor, 'DELETE', `/api/companies/${companyId}/members/${target.id}`)
}

export function change(w: World, actor: Person, target: Person, role: string, from: string) {
  const body = { from: { role: from }, set: { role } }
  return act(w.hub, actor, 'PUT', `${w.base}/members/${target.id}`, body)
}

export async function rolesOf(w: World): Promise<Record<string, unknown>> {
  const rows = await w.hub.test.asOwner(
    `select u.email, m.role from auth.member m join auth."user" u on u.id = m.user_id
      where m.company_id = $1 order by u.email`,
    [w.companyId],
  )
  return Object.fromEntries(rows.map((row) => [String(row.email).split('@')[0], row.role]))
}

export async function roleOf(w: World, target: Person): Promise<string> {
  const rows = await w.hub.test.asOwner(
    'select role from auth.member where company_id = $1 and user_id = $2',
    [w.companyId, target.id],
  )
  return String(Object(rows[0]).role ?? 'member')
}

/** The change as a screen read just now sends it. */
export async function changeSeen(w: World, actor: Person, target: Person, role: string) {
  return change(w, actor, target, role, await roleOf(w, target))
}
