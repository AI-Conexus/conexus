import assert from 'node:assert/strict'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { call } from '../../testing/test-hub.ts'
import { libraryCall } from './test-library.ts'

export const CLOSED_TEAM_PATHS = [
  '/organization/list-teams',
  '/organization/set-active-team',
  '/organization/list-user-teams',
  '/organization/list-team-members',
]

/** The library's writes of a company's groups as the screen sends them, by one person. */
export function groupsOf(hub: Hub, companyId: string) {
  function send(person: Person, name: string, body: object) {
    return libraryCall(hub, person, {
      method: 'POST',
      url: `/api/auth/organization/${name}`,
      body: { organizationId: companyId, ...body },
    })
  }
  return {
    create: (person: Person, name: string) => send(person, 'create-team', { name }),
    // This one endpoint takes the company inside `data`.
    rename: (person: Person, teamId: string, name: string) =>
      send(person, 'update-team', { teamId, data: { name, organizationId: companyId } }),
    remove: (person: Person, teamId: string) => send(person, 'remove-team', { teamId }),
    add: (person: Person, teamId: string, userId: string) =>
      send(person, 'add-team-member', { teamId, userId }),
    take: (person: Person, teamId: string, userId: string) =>
      send(person, 'remove-team-member', { teamId, userId }),
    /** The new group's id. */
    async made(person: Person, name: string): Promise<string> {
      const created = await send(person, 'create-team', { name })
      assert.equal(created.statusCode, 200, created.body)
      return String(Object(created.json()).id)
    },
  }
}

/** The groups as the Hub lists them to `person`: each one's name and its people's names. */
export async function groupsSeenBy(hub: Hub, person: Person, companyId: string) {
  const answer = await call(hub, person, 'GET', `/api/companies/${companyId}/teams`)
  assert.equal(answer.statusCode, 200, answer.body)
  const teams: { name: string; members: { name: string }[] }[] = Object(answer.json()).teams
  return teams.map((team) => [team.name, team.members.map((member) => member.name)])
}
