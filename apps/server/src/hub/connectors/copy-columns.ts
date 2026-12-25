import type { discoverTables, SourceServed } from '@conexus/connectors'
import { sourceOf } from '@conexus/connectors'
import type { CopyTable } from './copy-table.ts'

/** A column of the dictionary, as the lake keeps it. */
export type CopyColumn = Readonly<{ name: string; type: string; description: string | null }>

/**
 * The dictionary's columns of each declared table it answered, by source, and in `missing` the
 * sources it answered without; a table in neither is one the source did not answer. `NOT_SERVED`:
 * the copy cannot read this source, so its dictionary was not asked.
 */
export type CopyColumns =
  | Extract<SourceServed, { kind: 'NOT_SERVED' }>
  | Readonly<{
      kind: 'READ'
      columns: ReadonlyMap<string, readonly CopyColumn[]>
      missing: ReadonlySet<string>
      /** `columns` lists every table the source has, so a table not in it is gone. */
      complete?: true
      /** The account's own tables the source listed; absent for a connector with none. */
      tables?: readonly CopyTable[]
      /** By source, the titled columns a table of the account leaves out. */
      skipped?: ReadonlyMap<string, number>
    }>
  | Readonly<{ kind: 'UNAVAILABLE' }>

export function copyColumnsOf(discovered: Awaited<ReturnType<typeof discoverTables>>): CopyColumns {
  const columns = new Map<string, readonly CopyColumn[]>()
  const missing = new Set<string>()
  for (const { declaration, columns: answered, failed } of discovered)
    if (answered !== null) columns.set(sourceOf(declaration), answered)
    else if (failed === undefined) missing.add(sourceOf(declaration))
  return { kind: 'READ', columns, missing }
}
