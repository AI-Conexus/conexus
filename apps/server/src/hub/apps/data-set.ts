import type { DataAlias, Dataset, Manifest } from '@conexus/app-contract'

/** The lake data an app's published tables hold, by the name the app reads each. */
export type DataSet = ReadonlyMap<DataAlias, Dataset>

/**
 * Both versions' rows must be there: every column of either, and the longer window. Windows over two
 * columns, or one version without a window, leave the whole table.
 */
function union(one: Dataset, other: Dataset): Dataset {
  const { window, ...whole } = one
  const columns = [...new Set([...one.columns, ...other.columns])]
  if (window === undefined || other.window?.column !== window.column) return { ...whole, columns }
  const months = Math.max(window.months, other.window.months)
  return { ...whole, columns, window: { column: window.column, months } }
}

/**
 * The union of what the Prévia's version and the published one read, since the two share the app's
 * schemas; a name that reads two lake tables has no union.
 */
export function dataSetOf(
  live: Manifest | null,
  published: Manifest | null,
): Readonly<{ kind: 'SET'; set: DataSet }> | Readonly<{ kind: 'CHANGED'; alias: DataAlias }> {
  const set = new Map(live?.data?.map((one) => [one.alias, one]))
  for (const one of published?.data ?? []) {
    const held = set.get(one.alias)
    if (held !== undefined && held.table !== one.table) return { kind: 'CHANGED', alias: one.alias }
    set.set(one.alias, held === undefined ? one : union(held, one))
  }
  return { kind: 'SET', set }
}
