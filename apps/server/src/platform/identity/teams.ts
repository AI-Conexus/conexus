import type { CompanyId, TeamView } from '@conexus/contracts'
import { PersonId, TeamId } from '@conexus/contracts'
import { and, asc, eq } from 'drizzle-orm'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import { memberDoors } from './member-doors.ts'
import { member, team, teamMember, user } from './schema.ts'

/** The company's groups by name, each with its people who are members of the company now. */
export async function teamsOf(tx: ReadTx, companyId: CompanyId): Promise<TeamView[]> {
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
    teamsOf(tx, proof.companyId),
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
