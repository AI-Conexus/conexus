import type {
  AppReading,
  CompanyId,
  ConnectionAccess,
  DataGrantTarget,
  GrantTo,
  LakeChange,
  PersonId,
} from '@conexus/hub-api'
import { ConnectionId, LAKE_LAYERS, LakeAccess } from '@conexus/hub-api'
import type { SQL } from 'drizzle-orm'
import { and, eq, inArray, or } from 'drizzle-orm'
import type { CommandTx, Database } from '../../platform/database.ts'
import { transactionLock, violatedReference } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { recordAdmin } from '../audit/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { Granted, Row } from './grant-rows.ts'
import {
  CONNECTION_KINDS,
  connectionAccessOf,
  connectionRows,
  inReadOrder,
  keyOf,
  LAKE_KINDS,
  lakeAccessOf,
  layerRows,
  onLayer,
  sameTarget,
  targetOf,
} from './grant-rows.ts'
import type { AccessSources } from './model.ts'
import { dataGrant } from './tables.ts'

export type DataGrantDeps = Readonly<{
  database: Database
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs' | 'teamIdsOf'>
  sources: Pick<AccessSources, 'effectOf' | 'operationsOf' | 'appsReading' | 'lakeNames'>
}>

type Who = Readonly<{ personId: PersonId; companyId: CompanyId }>

/**
 * Whether a unit of access must be written (code C38): not when it already stands as chosen, so a
 * repeated write succeeds (RFC 9110 13.1.1), and never over one its author did not see.
 */
function mustWrite<Access>(
  standing: Access,
  change: Readonly<{ from: Access; access: Access }>,
): boolean {
  if (JSON.stringify(standing) === JSON.stringify(change.access)) return false
  if (JSON.stringify(standing) !== JSON.stringify(change.from)) throw new Failure('WRITE_STALE')
  return true
}

/** A foreign key that failed names what left meanwhile: the target, or the thing granted. */
function refusedGrant(error: unknown): unknown {
  const reference = violatedReference(error)
  if (reference === 'data_grant_member_fkey' || reference === 'data_grant_team_fkey')
    return new Failure('DATA_GRANT_TARGET_GONE', { cause: error })
  if (reference !== undefined && reference !== 'data_grant_company_id_fkey')
    return new Failure('DATA_GRANT_RESOURCE_GONE', { cause: error })
  return error
}

/** A person given access is the line's subject, so the Registro names them. */
function subjectOf(to: GrantTo): { subjectPersonId?: PersonId } {
  return to.kind === 'PERSON' ? { subjectPersonId: to.personId } : {}
}

/**
 * The rows of one target's writes, after every other writer of the same pair (code C65): under the
 * lock the standing access is the committed one, and it holds until this transaction ends.
 */
async function standingRows(
  tx: CommandTx,
  granted: Granted,
  pair: string,
  which: SQL | undefined,
): Promise<{ rows: Row[]; where: SQL | undefined }> {
  await transactionLock(tx, `data-grant:${granted.companyId}:${pair}`)
  const where = and(eq(dataGrant.companyId, granted.companyId), sameTarget(granted.to), which)
  return { rows: await tx.select().from(dataGrant).where(where), where }
}

async function replaceRows(tx: CommandTx, where: SQL | undefined, rows: Row[]): Promise<void> {
  try {
    await tx.delete(dataGrant).where(where)
    if (rows.length > 0) await tx.insert(dataGrant).values(rows)
  } catch (error) {
    throw refusedGrant(error)
  }
}

/** The record's line of a change, committed with the rows it describes. */
function recordGrant(
  tx: CommandTx,
  granted: Granted,
  on: Extract<Parameters<typeof recordAdmin>[3], { kind: 'DATA_GRANT_SET' }>['on'],
): Promise<void> {
  return recordAdmin(
    tx,
    granted.companyId,
    { personId: granted.by, kind: 'MEMBER' },
    { kind: 'DATA_GRANT_SET', ...subjectOf(granted.to), to: granted.to, on },
  )
}

/** Every target with a grant, each with its connections and the lake, and the apps that read. */
function listOf(
  deps: DataGrantDeps,
  who: Who,
): Promise<{ targets: DataGrantTarget[]; apps: AppReading[] }> {
  return deps.identity.readAs(who, 'readDataGrants', async (tx) => {
    const rows = await tx.select().from(dataGrant).where(eq(dataGrant.companyId, who.companyId))
    const byTarget = new Map<string, { to: GrantTo; rows: Row[] }>()
    for (const row of rows) {
      const to = targetOf(row)
      const found = byTarget.get(keyOf(to)) ?? { to, rows: [] }
      found.rows.push(row)
      byTarget.set(keyOf(to), found)
    }
    const targets = [...byTarget.values()].map(({ to, rows: own }) => {
      const byConnection = Map.groupBy(
        own.filter((row) => row.connectionId !== null),
        (row) => String(row.connectionId),
      )
      return {
        to,
        connections: [...byConnection].map(([connectionId, each]) => ({
          connectionId: ConnectionId.parse(connectionId),
          access: connectionAccessOf(each),
        })),
        lake: lakeAccessOf(own.filter((row) => row.connectionId === null)),
      }
    })
    return { targets, apps: await deps.sources.appsReading(tx, who.companyId) }
  })
}

async function setConnection(
  deps: DataGrantDeps,
  who: Who,
  body: Readonly<{
    to: GrantTo
    connectionId: ConnectionId
    from: ConnectionAccess
    access: ConnectionAccess
  }>,
): Promise<void> {
  await deps.identity.commandAs(who, 'manageDataGrants', async (tx) => {
    const offered = await deps.sources.operationsOf(tx, {
      companyId: who.companyId,
      connectionId: body.connectionId,
    })
    if (offered === undefined) throw new Failure('DATA_GRANT_RESOURCE_GONE')
    if (
      body.access.kind === 'TOOLS' &&
      body.access.operations.some((each) => !offered.includes(each))
    )
      throw new Failure('REQUEST_MALFORMED', { details: { reason: 'TOOL_NOT_IN_KIT' } })
    const granted = { companyId: who.companyId, to: body.to, by: who.personId, at: new Date() }
    const { rows, where } = await standingRows(
      tx,
      granted,
      `${keyOf(body.to)}:${body.connectionId}`,
      and(
        inArray(dataGrant.onKind, [...CONNECTION_KINDS]),
        eq(dataGrant.connectionId, body.connectionId),
      ),
    )
    function inRead(access: ConnectionAccess): ConnectionAccess {
      return connectionAccessOf(connectionRows(granted, body.connectionId, access))
    }
    const previous = connectionAccessOf(rows)
    const access = inRead(body.access)
    if (!mustWrite(previous, { from: inRead(body.from), access })) return
    await replaceRows(tx, where, connectionRows(granted, body.connectionId, access))
    await recordGrant(tx, granted, {
      kind: 'CONNECTION',
      connectionId: body.connectionId,
      access,
      previous,
    })
  })
}

async function setLake(
  deps: DataGrantDeps,
  who: Who,
  body: Readonly<{ to: GrantTo; lake: LakeChange }>,
): Promise<void> {
  await deps.identity.commandAs(who, 'manageDataGrants', async (tx) => {
    const granted = { companyId: who.companyId, to: body.to, by: who.personId, at: new Date() }
    const { rows, where } = await standingRows(
      tx,
      granted,
      `${keyOf(body.to)}:lake`,
      inArray(dataGrant.onKind, [...LAKE_KINDS]),
    )
    const previous = lakeAccessOf(rows)
    // Every layer is checked before the first is written: one that changed refuses them all.
    const changed = LAKE_LAYERS.flatMap((layer) => {
      const change = body.lake[layer]
      if (change === undefined) return []
      const access = inReadOrder(granted, layer, change.access)
      const from = inReadOrder(granted, layer, change.from)
      return mustWrite(previous[layer], { from, access }) ? [{ layer, access }] : []
    })
    if (changed.length === 0) return
    await replaceRows(
      tx,
      and(where, or(...changed.map(({ layer }) => onLayer(layer)))),
      changed.flatMap(({ layer, access }) => layerRows(granted, layer, access)),
    )
    const written = Object.fromEntries(changed.map(({ layer, access }) => [layer, access]))
    await recordGrant(tx, granted, {
      kind: 'LAKE',
      access: LakeAccess.parse({ ...previous, ...written }),
      previous,
    })
  })
}

/** The grants' routes' work: change a connection's, change the lake's, list them all. */
export function dataGrantsOf(deps: DataGrantDeps) {
  return Object.freeze({
    setConnection: (who: Who, body: Parameters<typeof setConnection>[2]) =>
      setConnection(deps, who, body),
    setLake: (who: Who, body: Parameters<typeof setLake>[2]) => setLake(deps, who, body),
    list: (who: Who) => listOf(deps, who),
  })
}
