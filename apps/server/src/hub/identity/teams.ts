import type { CompanyId, TeamView } from '@conexus/hub-api'
import { PersonId, TeamId } from '@conexus/hub-api'
import { and, asc, eq } from 'drizzle-orm'
import type { Database, ReadTx } from '../../platform/database.ts'
import { memberDoors } from './member-doors.ts'
import { member, team, teamMember, user } from './tables.ts'

/** The company's groups by name, each with its people who are members of the company now. */
async function readTeams(tx: ReadTx, companyId: CompanyId): Promise<TeamView[]> {
  const rows = await tx
    .select({ id: team.id, name: team.name, personId: user.id, personName: user.name })
    .from(team)
    .leftJoin(teamMember, eq(teamMember.teamId, team.id))
    .leftJoin(
      member,
      and(eq(member.userId, teamMember.userId), eq(member.organizationId, team.organizationId)),
    )
    .leftJoin(user, eq(user.id, member.userId))
    .where(eq(team.organizationId, companyId))
    .orderBy(asc(team.name), asc(team.id), asc(user.name), asc(user.id))
  const teams = new Map<string, TeamView>()
  for (const row of rows) {
    const found = teams.get(row.id) ?? { id: TeamId.parse(row.id), name: row.name, members: [] }
    teams.set(row.id, found)
    if (row.personId === null || row.personName === null) continue
    found.members.push({ personId: PersonId.parse(row.personId), name: row.personName })
  }
  return [...teams.values()]
}

/** The groups as any member of the company reads them. */
export function listGroups(
  database: Database,
  input: { personId: PersonId; companyId: CompanyId },
): Promise<TeamView[]> {
  return memberDoors(database).readAs(input, 'readTeams', (tx, proof) =>
    readTeams(tx, proof.companyId),
  )
}

/** The company's groups the person is in, read in the caller's transaction. */
export async function teamIdsOf(
  tx: ReadTx,
  companyId: CompanyId,
  personId: PersonId,
): Promise<readonly TeamId[]> {
  const rows = await tx
    .select({ id: team.id })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(and(eq(team.organizationId, companyId), eq(teamMember.userId, personId)))
    .orderBy(asc(team.id))
  return rows.map((row) => TeamId.parse(row.id))
}

/** The company's members, each with the groups they are in: who an app of the company opens to. */
export async function audienceOf(
  tx: ReadTx,
  companyId: CompanyId,
): Promise<{ personId: PersonId; name: string; teams: { teamId: TeamId; name: string }[] }[]> {
  const rows = await tx
    .select({ personId: user.id, name: user.name, teamId: team.id, teamName: team.name })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .leftJoin(teamMember, eq(teamMember.userId, member.userId))
    .leftJoin(
      team,
      and(eq(team.id, teamMember.teamId), eq(team.organizationId, member.organizationId)),
    )
    .where(eq(member.organizationId, companyId))
    .orderBy(asc(user.name), asc(user.id), asc(team.name))
  const people = new Map<string, Awaited<ReturnType<typeof audienceOf>>[number]>()
  for (const row of rows) {
    const found = people.get(row.personId) ?? {
      personId: PersonId.parse(row.personId),
      name: row.name,
      teams: [],
    }
    people.set(row.personId, found)
    if (row.teamId !== null && row.teamName !== null)
      found.teams.push({ teamId: TeamId.parse(row.teamId), name: row.teamName })
  }
  return [...people.values()]
}
