import type {
  AppReading,
  CompanyId,
  ConnectionAccess,
  DataGrantTarget,
  GrantTo,
  LakeAccess,
  LakePlace,
  PersonId,
  StateOf,
  setConnectionAccess,
  setLakeAccess,
} from '@conexus/contracts'
import { ConnectionId, LAKE_LAYERS, same, withMark, withoutMark } from '@conexus/contracts'
import type { SQL } from 'drizzle-orm'
import { and, eq, inArray, or } from 'drizzle-orm'
import type { z } from 'zod'
import type { CommandTx, Database } from '../../infra/database/database.ts'
import { transactionLock, violatedReference } from '../../infra/database/database.ts'
import type { Compared, Edit, Sent } from '../../infra/edit/edit.ts'
import { noRule } from '../../infra/edit/edit.ts'
import { Failure } from '../../infra/failure.ts'
import { recordAdmin } from '../../platform/audit/index.ts'
import type { IdentityPorts } from '../../platform/identity/index.ts'
import type { Granted, Row } from './grant-rows.ts'
import {
  CONNECTION_KINDS,
  connectionAccessOf,
  connectionRows,
  keyOf,
  LAKE_KINDS,
  lakeAccessOf,
  layerRows,
  layersInReadOrder,
  onLayer,
  sameTarget,
  targetOf,
} from './grant-rows.ts'
import type { AccessSources } from './model.ts'
import { dataGrant } from './schema.ts'

export type DataGrantDeps = Readonly<{
  database: Database
  identity: Pick<
    IdentityPorts,
    'commandAs' | 'readAs' | 'teamIdsOf' | 'teamsOf' | 'companyMembersOf' | 'membersAllowed'
  >
  sources: Pick<
    AccessSources,
    'effectOf' | 'operationsOf' | 'appsReading' | 'lakeNames' | 'lakeFolders'
  >
}>

type Who = Readonly<{ personId: PersonId; companyId: CompanyId }>

type ConnectionAt = Readonly<{ to: GrantTo; connectionId: ConnectionId }>
type LakeAt = Readonly<{
  to: GrantTo
  place: z.output<typeof setLakeAccess.input.body>['place']
}>
type ConnectionState = StateOf<typeof setConnectionAccess>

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
 * Every writer of one target's grants on one thing takes this first (code C65): under it the
 * standing access is the committed one, and it holds until the transaction ends.
 */
function grantLock(tx: CommandTx, companyId: CompanyId, pair: string): Promise<void> {
  return transactionLock(tx, `data-grant:${companyId}:${pair}`)
}

/** The rows of one target of the grants `which` names. */
function grantsOn(granted: Granted, which: SQL | undefined): SQL | undefined {
  return and(eq(dataGrant.companyId, granted.companyId), sameTarget(granted.to), which)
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

function setConnection(
  deps: DataGrantDeps,
  who: Who,
  at: ConnectionAt,
  edit: Edit<ConnectionState>,
): Promise<Compared<void>> {
  return deps.identity.commandAs(who, 'manageDataGrants', async (tx) => {
    const offered = await deps.sources.operationsOf(tx, {
      companyId: who.companyId,
      connectionId: at.connectionId,
    })
    if (offered === undefined) throw new Failure('DATA_GRANT_RESOURCE_GONE')
    const wanted = edit.sent.set.access
    if (wanted?.kind === 'TOOLS' && wanted.operations.some((each) => !offered.includes(each)))
      throw new Failure('REQUEST_MALFORMED', { details: { reason: 'TOOL_NOT_IN_KIT' } })
    const granted = { companyId: who.companyId, to: at.to, by: who.personId, at: new Date() }
    const where = grantsOn(
      granted,
      and(
        inArray(dataGrant.onKind, [...CONNECTION_KINDS]),
        eq(dataGrant.connectionId, at.connectionId),
      ),
    )
    function inRead(access: ConnectionAccess): ConnectionAccess {
      return connectionAccessOf(connectionRows(granted, at.connectionId, access))
    }
    return edit.commit((work) => work(tx), {
      lock: () => grantLock(tx, who.companyId, `${keyOf(at.to)}:${at.connectionId}`),
      read: async () => ({
        access: connectionAccessOf(await tx.select().from(dataGrant).where(where)),
      }),
      canonical: ({ access }) => (access === undefined ? {} : { access: inRead(access) }),
      valid: noRule,
      write: async (_, next, previous) => {
        await replaceRows(tx, where, connectionRows(granted, at.connectionId, next.access))
        await recordGrant(tx, granted, {
          kind: 'CONNECTION',
          connectionId: at.connectionId,
          access: next.access,
          previous: previous.access,
        })
      },
      already: () => Promise.resolve(),
    })
  })
}

/** A change made on one place writes only that place's mark: it gives it or takes it away. */
function onlyPlace(granted: Granted, place: LakePlace, { from, set }: Sent<LakeAccess>): boolean {
  const seen = { ...lakeAccessOf([]), ...from }
  const wanted = layersInReadOrder(granted, set)
  return [withMark(seen, place), withoutMark(seen, place)].some((next) =>
    same(layersInReadOrder(granted, { [place.layer]: next[place.layer] }), wanted),
  )
}

/** Whether the place the author opened still is that one: its folder listed, its table under the same name. */
async function placeStands(
  tx: CommandTx,
  deps: DataGrantDeps,
  companyId: CompanyId,
  place: LakePlace,
): Promise<boolean> {
  switch (place.kind) {
    case 'LAYER':
      return true
    case 'FOLDER': {
      const folders = await deps.sources.lakeFolders(tx, companyId, place.layer)
      return folders.includes(place.folder)
    }
    case 'TABLE': {
      const names = await deps.sources.lakeNames(tx)
      const name =
        place.layer === 'gold'
          ? names.models.get(place.id)
          : names.tables.get(place.id)?.[place.layer]
      return name === place.name
    }
    default:
      return place satisfies never
  }
}

/**
 * A folder is marked by name, so a save adds one only while the lake lists it: a folder emptied since
 * the screen read it would be read by its holder if the name came back. One already held stays.
 */
async function addedFoldersStand(
  tx: CommandTx,
  deps: DataGrantDeps,
  companyId: CompanyId,
  previous: LakeAccess,
  next: LakeAccess,
): Promise<boolean> {
  for (const layer of LAKE_LAYERS) {
    const wanted = next[layer]
    if (wanted.kind !== 'FOLDERS') continue
    const had = previous[layer]
    const held = had.kind === 'FOLDERS' ? had.folders : []
    const added = wanted.folders.filter((folder) => !held.includes(folder))
    if (added.length === 0) continue
    const listed = await deps.sources.lakeFolders(tx, companyId, layer)
    if (!added.every((folder) => listed.includes(folder))) return false
  }
  return true
}

function setLake(
  deps: DataGrantDeps,
  who: Who,
  at: LakeAt,
  edit: Edit<LakeAccess>,
): Promise<Compared<void>> {
  return deps.identity.commandAs(who, 'manageDataGrants', async (tx) => {
    const granted = { companyId: who.companyId, to: at.to, by: who.personId, at: new Date() }
    const where = grantsOn(granted, inArray(dataGrant.onKind, [...LAKE_KINDS]))
    const { place } = at
    // A grant names tables by id and places by name, so the place is checked here, before anything
    // is compared: a repeat on a place that is gone is refused too.
    if (place.kind !== 'LAKE') {
      if (!onlyPlace(granted, place, edit.sent))
        throw new Failure('REQUEST_MALFORMED', { details: { reason: 'OUTSIDE_PLACE' } })
      if (!(await placeStands(tx, deps, who.companyId, place))) throw new Failure('WRITE_STALE')
    }
    return edit.commit((work) => work(tx), {
      lock: () => grantLock(tx, who.companyId, `${keyOf(at.to)}:lake`),
      read: async () => lakeAccessOf(await tx.select().from(dataGrant).where(where)),
      canonical: (parts) => layersInReadOrder(granted, parts),
      valid: noRule,
      // Only the layers that changed are replaced; the other rows stay as they are.
      write: async (_, next, previous, changed) => {
        if (!(await addedFoldersStand(tx, deps, who.companyId, previous, next)))
          throw new Failure('WRITE_STALE')
        const layers = LAKE_LAYERS.filter((layer) => changed[layer] !== undefined)
        await replaceRows(
          tx,
          and(where, or(...layers.map(onLayer))),
          layers.flatMap((layer) => layerRows(granted, layer, next[layer])),
        )
        await recordGrant(tx, granted, { kind: 'LAKE', access: next, previous })
      },
      already: () => Promise.resolve(),
    })
  })
}

/** The grants' routes' work: change a connection's, change the lake's, list them all. */
export function dataGrantsOf(deps: DataGrantDeps) {
  return Object.freeze({
    setConnection: (who: Who, at: ConnectionAt, edit: Edit<ConnectionState>) =>
      setConnection(deps, who, at, edit),
    setLake: (who: Who, at: LakeAt, edit: Edit<LakeAccess>) => setLake(deps, who, at, edit),
    list: (who: Who) => listOf(deps, who),
  })
}
