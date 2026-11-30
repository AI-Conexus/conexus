import type { Manifest } from '@conexus/app-contract'
import { connectorOf } from '@conexus/connectors'
import type { CompanyId, Opens, PersonId, ProjectId } from '@conexus/hub-api'
import { ConnectionId, ConnectorId, OperationId } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import type { IdentityPorts, Speaker } from '../identity/public.ts'
import { audienceOf, speakerOf } from '../identity/public.ts'
import { appUsersOf } from '../projects/public.ts'
import { readOf } from './grants.ts'
import { operationLabel } from './operation-facts.ts'
import { usable } from './rows.ts'
import { connection, projectConnection } from './tables.ts'

type Home = { id: string; name: string; connector: string }
type Listener = {
  personId: PersonId
  name: string | null
  teams: { teamId: Opens['teams'][number]['teamId']; name: string }[]
  speaker: Speaker | undefined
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

/** Who passes to read as one line: each group with how many of it, and who is in no group apart. */
function grouped(home: Home, targets: readonly Target[], newly: readonly Listener[]): Opens {
  const teams = new Map<string, Opens['teams'][number]>()
  for (const team of newly.flatMap((one) => one.teams)) {
    const counted = teams.get(team.teamId) ?? { ...team, count: 0 }
    teams.set(team.teamId, { ...counted, count: counted.count + 1 })
  }
  return {
    resource: {
      connectionId: ConnectionId.parse(home.id),
      label: home.name,
      operations: targets.map((target) => operationLabel(home.connector, target.operationId)),
    },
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
 * Who passes to read each connection the version declares once who decides publishes it, a photo
 * and not a gate (card of step C, U4): the app's audience less who reaches the connection's
 * declared reads already. Who decides is an owner or an administrator, who reaches every
 * connection by their role.
 */
export function opensOf(identity: Pick<IdentityPorts, 'mayUseEach'>) {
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
      if (newly.length > 0) opens.push(grouped(home, targets, newly))
    }
    return opens
  }
}
