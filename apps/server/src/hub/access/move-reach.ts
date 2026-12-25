import type { CompanyId, LakeFolder, LakeLayer, PersonId, ReachTarget } from '@conexus/hub-api'
import { LakeTableName } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { lakeReachOf, reachesTable } from '../identity/public.ts'
import type { DataGrantDeps } from './data-grants.ts'
import type { Row } from './granted-reach.ts'
import { containerOf } from './granted-reach.ts'
import type { LakeNames } from './model.ts'
import { dataGrant } from './tables.ts'

type Move = Readonly<{
  companyId: CompanyId
  layer: LakeLayer
  table: LakeTableName
  folder: LakeFolder | null
}>

/** The lake's names once the table has the folder's, so a mark on the table itself goes with it. */
function movedNames(names: LakeNames, { layer, table }: Move, to: LakeTableName): LakeNames {
  if (layer === 'silver') {
    const tables = [...names.tables]
    const found = tables.find(([, each]) => each.silver === table)
    if (found !== undefined)
      return { ...names, tables: new Map([...tables, [found[0], { ...found[1], silver: to }]]) }
  }
  if (layer === 'gold') {
    const found = [...names.models].find(([, name]) => name === table)
    if (found !== undefined)
      return { ...names, models: new Map([...names.models, [found[0], to]]) }
  }
  // Bronze never moves, and a name the layer does not hold has no one to read it.
  throw new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })
}

type Subject = Readonly<{ target: ReachTarget; holds: (row: Row) => boolean }>

/**
 * The company, its groups and the people whose role does not already read every table, in the order
 * "Quem lê" lists them, each with the rows that reach it.
 */
async function subjectsOf(
  tx: ReadTx,
  deps: DataGrantDeps,
  companyId: CompanyId,
): Promise<Subject[]> {
  const teams = await deps.identity.teamsOf(tx, companyId)
  const members = await deps.identity.companyMembersOf(tx, companyId)
  const byRole = new Set<PersonId>(
    await deps.identity.membersAllowed(tx, {
      companyId,
      action: 'manageDataGrants',
      locks: false,
    }),
  )
  function company(row: Row) {
    return row.toKind === 'COMPANY'
  }
  return [
    { target: { kind: 'COMPANY' }, holds: company },
    ...teams.map(({ id, name }) => ({
      target: { kind: 'TEAM' as const, teamId: id, name },
      holds: (row: Row) => company(row) || row.teamId === id,
    })),
    ...members
      .filter(({ personId }) => !byRole.has(personId))
      .map(({ personId, name }) => {
        const own = new Set<string>(
          teams
            .filter((team) => team.members.some((each) => each.personId === personId))
            .map((team) => team.id),
        )
        return {
          target: { kind: 'PERSON' as const, personId, name },
          holds: (row: Row) =>
            company(row) || row.personId === personId || own.has(row.teamId ?? ''),
        }
      }),
  ]
}

/**
 * Who stops and who starts reading the table if it moves into `folder`: each one's marks, read by the
 * server's one rule of reach before the move and after it.
 */
export async function moveReachOf(tx: ReadTx, deps: DataGrantDeps, move: Move) {
  const base = move.table.split('__').at(-1) ?? move.table
  const to = LakeTableName.safeParse(move.folder === null ? base : `${move.folder}__${base}`)
  if (!to.success) throw new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })
  const names = await deps.sources.lakeNames(tx)
  const after = movedNames(names, move, to.data)
  const rows = await tx.select().from(dataGrant).where(eq(dataGrant.companyId, move.companyId))
  function reads(marks: readonly Row[], of: LakeNames, name: LakeTableName) {
    const reach = lakeReachOf(marks.flatMap((row) => containerOf(row, of)))
    return reachesTable(reach, move.layer, name)
  }
  const loses: ReachTarget[] = []
  const gains: ReachTarget[] = []
  for (const { target, holds } of await subjectsOf(tx, deps, move.companyId)) {
    const marks = rows.filter(holds)
    const before = reads(marks, names, move.table)
    if (before === reads(marks, after, to.data)) continue
    ;(before ? loses : gains).push(target)
  }
  return { loses, gains }
}
