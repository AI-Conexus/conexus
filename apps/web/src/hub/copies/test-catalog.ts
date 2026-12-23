import type { LakeLayer, LakeTableSummary, TreatedTables } from '@conexus/hub-api'
import { LAKE_LAYERS, LakeCatalog, listLakeCatalog } from '@conexus/hub-api'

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
  return { layer: 'bronze', name, label, description, rows, freshness, connection, next }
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
  const label = table.layer === 'silver' ? table.label : null
  return { layer, name, label, description, rows, freshness, connection: null, next: null }
}

/** The lake's catalog the Hub answers for these tables, as a test of the screens holds them. */
export function catalogOf(
  held: Readonly<{
    tables?: readonly LakeTableSummary[]
    treated?: TreatedTables | null
    made?: Partial<Record<LakeLayer, readonly string[]>>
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
    ).map((path) => ({ layer, path })),
  )
  return listLakeCatalog.success.body.parse({ folders, tables })
}
