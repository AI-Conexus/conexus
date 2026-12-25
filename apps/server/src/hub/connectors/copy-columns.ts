import type { discoverTables, SourceServed, TableSourceFailure } from '@conexus/connectors'
import { isRefusedLogin, sourceOf } from '@conexus/connectors'

/** A column of the dictionary, as the lake keeps it. */
export type CopyColumn = Readonly<{ name: string; type: string; description: string | null }>

/** The source refused the connection's login: what it answered, never its body (S41). */
export type LoginRefusedRead = Readonly<{
  kind: 'LOGIN_REFUSED'
  system: TableSourceFailure['system']
}>

/**
 * The dictionary's columns of each declared table it answered, by source, and in `missing` the
 * sources it answered without; a table in neither is one the source did not answer. `NOT_SERVED`:
 * the copy cannot read this source, so its dictionary was not asked.
 */
export type CopyColumns =
  | Extract<SourceServed, { kind: 'NOT_SERVED' }>
  | LoginRefusedRead
  | Readonly<{
      kind: 'READ'
      columns: ReadonlyMap<string, readonly CopyColumn[]>
      missing: ReadonlySet<string>
      /** `columns` lists every table the source has, so a table not in it is gone. */
      complete?: true
    }>
  | Readonly<{ kind: 'UNAVAILABLE' }>

export function copyColumnsOf(discovered: Awaited<ReturnType<typeof discoverTables>>): CopyColumns {
  const refused = discovered.find(({ failed }) => failed !== undefined && isRefusedLogin(failed))
  if (refused?.failed !== undefined)
    return { kind: 'LOGIN_REFUSED', system: refused.failed.system }
  const columns = new Map<string, readonly CopyColumn[]>()
  const missing = new Set<string>()
  for (const { declaration, columns: answered, failed } of discovered)
    if (answered !== null) columns.set(sourceOf(declaration), answered)
    else if (failed === undefined) missing.add(sourceOf(declaration))
  return { kind: 'READ', columns, missing }
}
