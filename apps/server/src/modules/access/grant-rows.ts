import { randomUUID } from 'node:crypto'
import type { CompanyId, ConnectionId, GrantTo, LakeLayer } from '@conexus/contracts'
import { ConnectionAccess, LakeAccess, PersonId, TeamId } from '@conexus/contracts'
import type { SQL } from 'drizzle-orm'
import { and, eq, or } from 'drizzle-orm'
import { dataGrant } from './schema.ts'

// What a row of `access.data_grant` says as an access, and an access as rows. No I/O.

export type Row = typeof dataGrant.$inferSelect

export const CONNECTION_KINDS = ['CONNECTION', 'TOOL'] as const
export const LAKE_KINDS = ['LAYER', 'FOLDER', 'LAKE_TABLE', 'TREATMENT_MODEL'] as const

export function targetOf(row: Row): GrantTo {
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

export function keyOf(to: GrantTo): string {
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

export function sameTarget(to: GrantTo): SQL | undefined {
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
export function connectionAccessOf(rows: readonly Row[]): ConnectionAccess {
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
export function lakeAccessOf(rows: readonly Row[]): LakeAccess {
  return LakeAccess.parse({
    bronze: layerOf(rows, 'bronze'),
    silver: layerOf(rows, 'silver'),
    gold: layerOf(rows, 'gold'),
  })
}

export type Granted = Readonly<{ companyId: CompanyId; to: GrantTo; by: PersonId; at: Date }>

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

export function connectionRows(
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

export function layerRows(
  granted: Granted,
  layer: LakeLayer,
  access: LakeAccess[LakeLayer],
): Row[] {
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

/** The stored rows of one layer: a `gold` model's row carries no layer. */
export function onLayer(layer: LakeLayer): SQL | undefined {
  const own = eq(dataGrant.layer, layer)
  return layer === 'gold' ? or(own, eq(dataGrant.onKind, 'TREATMENT_MODEL')) : own
}

/** One layer's access in the order a read gives it, so two statements of it compare. */
function inReadOrder<Layer extends LakeLayer>(
  granted: Granted,
  layer: Layer,
  access: LakeAccess[LakeLayer],
): LakeAccess[Layer] {
  return lakeAccessOf(layerRows(granted, layer, access))[layer]
}

/** The layers given, each in the order a read gives it. */
export function layersInReadOrder(
  granted: Granted,
  { bronze, silver, gold }: Partial<LakeAccess>,
): Partial<LakeAccess> {
  return {
    ...(bronze && { bronze: inReadOrder<'bronze'>(granted, 'bronze', bronze) }),
    ...(silver && { silver: inReadOrder<'silver'>(granted, 'silver', silver) }),
    ...(gold && { gold: inReadOrder<'gold'>(granted, 'gold', gold) }),
  }
}
