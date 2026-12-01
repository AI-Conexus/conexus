import type { Manifest } from '@conexus/app-contract'
import { connectorOf, sourceOf } from '@conexus/connectors'
import type { CompanyId, LakeTableId, Opens, PersonId, ProjectId } from '@conexus/hub-api'
import { ConnectionId, ConnectorId, OperationId } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { tablesReadBy } from '../apps/public.ts'
import type { IdentityPorts, PersonSpeaker } from '../identity/public.ts'
import { audienceOf, readsTable, speakerOf } from '../identity/public.ts'
import { appUsersOf } from '../projects/public.ts'
import type { MarkedTablesOf } from './apps-reading.ts'
import { readOf } from './grants.ts'
import { operationLabel } from './operation-facts.ts'
import { usable } from './rows.ts'
import { connection, projectConnection } from './tables.ts'

type Home = { id: string; name: string; connector: string }
type Listener = {
  personId: PersonId
  name: string | null
  teams: { teamId: Opens['teams'][number]['teamId']; name: string }[]
  speaker: PersonSpeaker | undefined
}
type Target = Parameters<IdentityPorts['mayUseEach']>[2][number]

/** The connection's reads the version declares, as targets; none when it declares no read of the kit. */
function targetsOf(home: Home, declared: NonNullable<Manifest['connectors']>): Target[] {
  const kit = connectorOf(home.connector)
  if (kit === undefined) return []
  const operations = declared.find((one) => one.connector === home.connector)?.operations ?? []
  return operations
    .filter((operation) => readOf(kit, operation) !== undefined)
    .map((operation) => ({
      connectionId: ConnectionId.parse(home.id),
      connectorId: ConnectorId.parse(home.connector),
      operationId: OperationId.parse(operation),
    }))
}

/** The label the kit gives a marked table, its lake name when the kit no longer declares it. */
function tableLabel(table: Readonly<{ name: string; connectorId: ConnectorId; source: string }>) {
  const declared = connectorOf(table.connectorId)?.tables?.declared ?? []
  return declared.find((each) => sourceOf(each) === table.source)?.label ?? table.name
}

/** Who passes to read as one line: each group with how many of it, and who is in no group apart. */
function grouped(resource: Opens['resource'], newly: readonly Listener[]): Opens {
  const teams = new Map<string, Opens['teams'][number]>()
  for (const team of newly.flatMap((one) => one.teams)) {
    const counted = teams.get(team.teamId) ?? { ...team, count: 0 }
    teams.set(team.teamId, { ...counted, count: counted.count + 1 })
  }
  return {
    resource,
    teams: [...teams.values()],
    people: newly
      .filter((one) => one.teams.length === 0)
      .map(({ personId, name }) => ({ personId, name })),
  }
}

/** The app's audience: the members, and who holds access to the app without being one. */
async function listenersOf(tx: ReadTx, ids: { companyId: CompanyId; projectId: ProjectId }) {
  const members = await audienceOf(tx, ids.companyId)
  const outside = (await appUsersOf(tx, ids))
    .filter((personId) => !members.some((one) => one.personId === personId))
    .map((personId) => ({ personId, name: null, teams: [] }))
  const listeners: Listener[] = []
  for (const one of [...members, ...outside])
    listeners.push({ ...one, speaker: await speakerOf(tx, ids.companyId, one.personId) })
  return listeners
}

/**
 * Who passes to read each connection and each lake table the version declares once who decides
 * publishes it, a photo and not a gate (card of step C, U4): the app's audience less who reaches
 * the connection's declared reads, or reads the table, already. Who decides is an owner or an
 * administrator, who reaches every connection and table by their role.
 */
export function opensOf(
  identity: Pick<IdentityPorts, 'mayUseEach' | 'mayReadTables'>,
  markedTablesOf: MarkedTablesOf,
) {
  /** Who of the listeners does not read the table already. */
  async function unreadBy(
    tx: ReadTx,
    companyId: CompanyId,
    listeners: readonly Listener[],
    tableId: LakeTableId,
  ): Promise<Listener[]> {
    const newly: Listener[] = []
    for (const one of listeners) {
      const reader = one.speaker && { companyId, personId: one.personId, role: one.speaker.role }
      const read = reader && (await identity.mayReadTables(tx, reader, [tableId]))
      if (read === undefined || !readsTable(read, tableId)) newly.push(one)
    }
    return newly
  }
  /** Who of the listeners does not reach every target already. */
  async function newlyOf(
    tx: ReadTx,
    companyId: CompanyId,
    listeners: readonly Listener[],
    targets: readonly Target[],
  ): Promise<Listener[]> {
    const newly: Listener[] = []
    for (const one of listeners) {
      const answers =
        one.speaker === undefined
          ? []
          : await identity.mayUseEach(companyId, one.speaker, targets, tx)
      if (answers.length === 0 || !answers.every(Boolean)) newly.push(one)
    }
    return newly
  }
  return async (
    tx: ReadTx,
    input: { companyId: CompanyId; projectId: ProjectId; version: Manifest },
  ): Promise<Opens[]> => {
    const { companyId, projectId } = input
    const homes = await tx
      .select({
        id: connection.id,
        name: connection.name,
        connector: projectConnection.connectorId,
      })
      .from(projectConnection)
      .innerJoin(connection, eq(connection.id, projectConnection.connectionId))
      .where(and(eq(projectConnection.projectId, projectId), usable))
    const listeners = await listenersOf(tx, { companyId, projectId })
    const opens: Opens[] = []
    for (const home of homes) {
      const targets = targetsOf(home, input.version.connectors ?? [])
      if (targets.length === 0) continue
      const newly = await newlyOf(tx, companyId, listeners, targets)
      const resource = {
        kind: 'CONNECTION',
        connectionId: ConnectionId.parse(home.id),
        label: home.name,
        operations: targets.map((target) => operationLabel(home.connector, target.operationId)),
      } as const
      if (newly.length > 0) opens.push(grouped(resource, newly))
    }
    for (const table of tablesReadBy(await markedTablesOf(tx), input.version)) {
      const newly = await unreadBy(tx, companyId, listeners, table.id)
      const resource = { kind: 'TABLE', tableId: table.id, label: tableLabel(table) } as const
      if (newly.length > 0) opens.push(grouped(resource, newly))
    }
    return opens
  }
}
