import { randomUUID } from 'node:crypto'
import type { AppReading, CompanyId, DataGrantTarget, GrantTo, LakeLayer } from '@conexus/hub-api'
import { ConnectionAccess, ConnectionId, LakeAccess, PersonId, TeamId } from '@conexus/hub-api'
import type { SQL } from 'drizzle-orm'
import { and, eq, inArray } from 'drizzle-orm'
import type { CommandTx, Database } from '../../platform/database.ts'
import { transactionLock, violatedReference } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { recordAdmin } from '../audit/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { AccessSources } from './model.ts'
import { dataGrant } from './tables.ts'

export type DataGrantDeps = Readonly<{
  database: Database
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs' | 'teamIdsOf'>
  sources: Pick<AccessSources, 'effectOf' | 'operationsOf' | 'appsReading' | 'lakeNames'>
}>

type Row = typeof dataGrant.$inferSelect
type Who = Readonly<{ personId: PersonId; companyId: CompanyId }>

const CONNECTION_KINDS = ['CONNECTION', 'TOOL'] as const
const LAKE_KINDS = ['LAYER', 'FOLDER', 'LAKE_TABLE', 'TREATMENT_MODEL'] as const

function targetOf(row: Row): GrantTo {
  switch (row.toKind) {
    case 'COMPANY':
      return { kind: 'COMPANY' }
    case 'TEAM':
      return { kind: 'TEAM', teamId: TeamId.parse(row.teamId) }
    case 'PERSON':
      return { kind: 'PERSON', personId: PersonId.parse(row.personId) }
    default:
      return row.toKind satisfies never
  }
}

function keyOf(to: GrantTo): string {
  switch (to.kind) {
    case 'COMPANY':
      return 'COMPANY'
    case 'TEAM':
      return `TEAM:${to.teamId}`
    case 'PERSON':
      return `PERSON:${to.personId}`
    default:
      return to satisfies never
  }
}

function sameTarget(to: GrantTo): SQL | undefined {
  switch (to.kind) {
    case 'COMPANY':
      return eq(dataGrant.toKind, 'COMPANY')
    case 'TEAM':
      return and(eq(dataGrant.toKind, 'TEAM'), eq(dataGrant.teamId, to.teamId))
    case 'PERSON':
      return and(eq(dataGrant.toKind, 'PERSON'), eq(dataGrant.personId, to.personId))
    default:
      return to satisfies never
  }
}

function sorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort()
}

/** A connection's rows of one target, as the screen chooses: a level, the tools, or nothing. */
function connectionAccessOf(rows: readonly Row[]): ConnectionAccess {
  const level = rows.find((row) => row.onKind === 'CONNECTION')?.level
  if (level !== undefined && level !== null) return { kind: level }
  const operations = sorted(
    rows.flatMap((row) => (row.operationId === null ? [] : [row.operationId])),
  )
  return ConnectionAccess.parse(
    operations.length === 0 ? { kind: 'NONE' } : { kind: 'TOOLS', operations },
  )
}

/** A layer's rows of one target: the whole layer, its folders with the tables chosen, or only tables. */
function layerOf(rows: readonly Row[], layer: LakeLayer) {
  const own = rows.filter((row) => row.layer === layer || (layer === 'gold' && row.layer === null))
  if (own.some((row) => row.onKind === 'LAYER')) return { kind: 'LAYER' }
  const folders = sorted(own.flatMap((row) => row.folder ?? []))
  if (layer === 'gold') {
    const models = sorted(own.flatMap((row) => row.treatmentModelId ?? []))
    if (folders.length > 0) return { kind: 'FOLDERS', folders, models }
    return models.length === 0 ? { kind: 'NONE' } : { kind: 'MODELS', models }
  }
  const tables = sorted(own.flatMap((row) => row.lakeTableId ?? []))
  if (folders.length > 0) return { kind: 'FOLDERS', folders, tables }
  return tables.length === 0 ? { kind: 'NONE' } : { kind: 'TABLES', tables }
}

/** The lake's rows of one target, layer by layer. */
function lakeAccessOf(rows: readonly Row[]): LakeAccess {
  return LakeAccess.parse({
    bronze: layerOf(rows, 'bronze'),
    silver: layerOf(rows, 'silver'),
    gold: layerOf(rows, 'gold'),
  })
}

type Granted = Readonly<{ companyId: CompanyId; to: GrantTo; by: PersonId; at: Date }>

function rowOf(granted: Granted, on: Partial<Row> & Pick<Row, 'onKind'>): Row {
  const { to } = granted
  return {
    id: randomUUID(),
    companyId: granted.companyId,
    toKind: to.kind,
    personId: to.kind === 'PERSON' ? to.personId : null,
    teamId: to.kind === 'TEAM' ? to.teamId : null,
    connectionId: null,
    operationId: null,
    level: null,
    layer: null,
    folder: null,
    lakeTableId: null,
    treatmentModelId: null,
    grantedBy: granted.by,
    grantedAt: granted.at,
    ...on,
  }
}

function connectionRows(
  granted: Granted,
  connectionId: ConnectionId,
  access: ConnectionAccess,
): Row[] {
  switch (access.kind) {
    case 'NONE':
      return []
    case 'READ':
    case 'WRITE':
      return [rowOf(granted, { onKind: 'CONNECTION', connectionId, level: access.kind })]
    case 'TOOLS':
      return sorted(access.operations).map((operationId) =>
        rowOf(granted, { onKind: 'TOOL', connectionId, operationId }),
      )
    default:
      return access satisfies never
  }
}

/** One row per id, each naming it in `key`, sorted. */
function rowsOn(granted: Granted, on: Pick<Row, 'onKind' | 'layer'>, key: Ids, ids: string[]) {
  return sorted(ids).map((id) => rowOf(granted, { ...on, [key]: id }))
}
type Ids = 'folder' | 'lakeTableId' | 'treatmentModelId'

function layerRows(granted: Granted, layer: LakeLayer, access: LakeAccess[LakeLayer]): Row[] {
  switch (access.kind) {
    case 'NONE':
      return []
    case 'LAYER':
      return [rowOf(granted, { onKind: 'LAYER', layer })]
    case 'TABLES':
      return rowsOn(granted, { onKind: 'LAKE_TABLE', layer }, 'lakeTableId', access.tables)
    case 'MODELS':
      return rowsOn(
        granted,
        { onKind: 'TREATMENT_MODEL', layer: null },
        'treatmentModelId',
        access.models,
      )
    case 'FOLDERS': {
      const folders = rowsOn(granted, { onKind: 'FOLDER', layer }, 'folder', access.folders)
      const chosen =
        'tables' in access
          ? ({ kind: 'TABLES', tables: access.tables } as const)
          : ({ kind: 'MODELS', models: access.models } as const)
      return [...folders, ...layerRows(granted, layer, chosen)]
    }
    default:
      return access satisfies never
  }
}

function lakeRows(granted: Granted, lake: LakeAccess): Row[] {
  return (['bronze', 'silver', 'gold'] as const).flatMap((layer) =>
    layerRows(granted, layer, lake[layer]),
  )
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
 * Replaces one target's rows of one kind in one transaction, one change of a pair after another
 * (code C65): the rows and the record's line commit together, and a body equal to what stands writes
 * nothing and leaves no line.
 */
async function replaceRows<A>(
  tx: CommandTx,
  input: Readonly<{
    granted: Granted
    pair: string
    which: SQL | undefined
    accessOf: (rows: readonly Row[]) => A
    next: A
    rows: Row[]
    entry: (previous: A) => Parameters<typeof recordAdmin>[3]
  }>,
): Promise<void> {
  const { granted } = input
  await transactionLock(tx, `data-grant:${granted.companyId}:${input.pair}`)
  const where = and(eq(dataGrant.companyId, granted.companyId), sameTarget(granted.to), input.which)
  const previous = input.accessOf(await tx.select().from(dataGrant).where(where))
  if (JSON.stringify(previous) === JSON.stringify(input.next)) return
  try {
    await tx.delete(dataGrant).where(where)
    if (input.rows.length > 0) await tx.insert(dataGrant).values(input.rows)
  } catch (error) {
    throw refusedGrant(error)
  }
  await recordAdmin(
    tx,
    granted.companyId,
    { personId: granted.by, kind: 'MEMBER' },
    input.entry(previous),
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

/** The grants' routes' work: replace a connection's, replace the lake's, list them all. */
export function dataGrantsOf(deps: DataGrantDeps) {
  async function setConnection(
    who: Who,
    body: Readonly<{ to: GrantTo; connectionId: ConnectionId; access: ConnectionAccess }>,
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
      const next = connectionAccessOf(connectionRows(granted, body.connectionId, body.access))
      await replaceRows(tx, {
        granted,
        pair: `${keyOf(body.to)}:${body.connectionId}`,
        which: and(
          inArray(dataGrant.onKind, [...CONNECTION_KINDS]),
          eq(dataGrant.connectionId, body.connectionId),
        ),
        accessOf: connectionAccessOf,
        next,
        rows: connectionRows(granted, body.connectionId, body.access),
        entry: (previous) => ({
          kind: 'DATA_GRANT_SET',
          ...subjectOf(body.to),
          to: body.to,
          on: { kind: 'CONNECTION', connectionId: body.connectionId, access: next, previous },
        }),
      })
    })
  }

  async function setLake(
    who: Who,
    body: Readonly<{ to: GrantTo; lake: LakeAccess }>,
  ): Promise<void> {
    await deps.identity.commandAs(who, 'manageDataGrants', async (tx) => {
      const granted = { companyId: who.companyId, to: body.to, by: who.personId, at: new Date() }
      const rows = lakeRows(granted, body.lake)
      const next = lakeAccessOf(rows)
      await replaceRows(tx, {
        granted,
        pair: `${keyOf(body.to)}:lake`,
        which: inArray(dataGrant.onKind, [...LAKE_KINDS]),
        accessOf: lakeAccessOf,
        next,
        rows,
        entry: (previous) => ({
          kind: 'DATA_GRANT_SET',
          ...subjectOf(body.to),
          to: body.to,
          on: { kind: 'LAKE', access: next, previous },
        }),
      })
    })
  }

  return Object.freeze({ setConnection, setLake, list: (who: Who) => listOf(deps, who) })
}
