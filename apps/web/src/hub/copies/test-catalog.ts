import type {
  LakeCatalog,
  LakeLayer,
  LakeTableSummary,
  LakeTableView,
  TreatedTables,
} from '@conexus/contracts'
import { getLakeTable, LAKE_LAYERS, listLakeCatalog } from '@conexus/contracts'

/** The folders a layer's table names carry, with the ones a person made. */
function pathsOf(names: readonly string[], made: readonly string[]): string[] {
  function above(name: string) {
    const levels = name.split('__').slice(0, -1)
    return levels.map((_, at) => levels.slice(0, at + 1).join('__'))
  }
  return [...new Set([...made, ...[...made, ...names].flatMap(above)])].sort()
}

function bronzeRow(table: LakeTableSummary) {
  const { name, label, description, rows, connection, next, lastRun } = table
  const freshness = lastRun === null ? { kind: 'NONE' } : { kind: 'COPY', run: lastRun }
  const writtenAt = lastRun?.outcome === 'COMPLETE' ? lastRun.endedAt : null
  return { layer: 'bronze', name, label, description, rows, freshness, writtenAt, connection, next }
}

function treatedRow(table: TreatedTables['tables'][number]) {
  const { layer, name, description, rows, lastRun, lastBuiltAt } = table
  const freshness =
    lastRun === null
      ? { kind: 'NONE' }
      : {
          kind: 'BUILD',
          state: lastRun.status,
          at: lastRun.at,
          builtAt: lastRun.status === 'BUILT' ? lastRun.at : lastBuiltAt,
        }
  const writtenAt = freshness.kind === 'BUILD' ? freshness.builtAt : null
  const label = table.layer === 'silver' ? table.label : null
  const row = { layer, name, label, description, rows, freshness, writtenAt }
  return { ...row, connection: null, next: null }
}

/** The lake's catalog the Hub answers for these tables, as a test of the screens holds them. */
export function catalogOf(
  held: Readonly<{
    tables?: readonly LakeTableSummary[]
    treated?: TreatedTables | null
    made?: Partial<Record<LakeLayer, readonly string[]>>
    /** When the folders in `made` were made; the Hub kept no time unless given. */
    madeAt?: string
  }>,
): LakeCatalog {
  const tables = [
    ...(held.tables ?? []).map(bronzeRow),
    ...(held.treated?.tables ?? []).map(treatedRow),
  ]
  const folders = LAKE_LAYERS.flatMap((layer) =>
    pathsOf(
      tables.filter((table) => table.layer === layer).map((table) => table.name),
      held.made?.[layer] ?? [],
    ).map((path) => {
      const createdAt = held.made?.[layer]?.includes(path) ? (held.madeAt ?? null) : null
      return { layer, path, createdAt }
    }),
  )
  return listLakeCatalog.success.body.parse({ folders, tables })
}

/** The one table the Hub answers for these tables; null when the layer holds none so named. */
export function tableViewOf(
  held: Readonly<{ tables?: readonly LakeTableSummary[]; treated?: TreatedTables | null }>,
  layer: LakeLayer,
  name: string,
): LakeTableView | null {
  if (layer === 'bronze') {
    const copy = held.tables?.find((table) => table.name === name)
    if (copy === undefined) return null
    const { columns, bytes, created } = copy
    const facts = { columns, bytes, created, treating: false }
    return getLakeTable.success.body.parse({ ...bronzeRow(copy), ...facts })
  }
  const table = held.treated?.tables.find((each) => each.layer === layer && each.name === name)
  if (table === undefined) return null
  const columns = table.layer === 'silver' ? table.columns : []
  const { bytes, created } = table
  const facts = { columns, bytes, created, treating: false }
  return getLakeTable.success.body.parse({ ...treatedRow(table), ...facts })
}
