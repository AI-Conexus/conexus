import type { discoverTables, Native, SourceServed, TableSourceFailure } from '@conexus/connectors'
import { isRefusedLogin, sourceOf } from '@conexus/connectors'
import type { SystemMessage } from '@conexus/contracts'
import { SYSTEM_CODE_MAX, SYSTEM_MESSAGE_MAX } from '@conexus/contracts'
import type { CopyTable } from './copy-table.ts'

/** A column of the dictionary, as the lake keeps it. */
export type CopyColumn = Readonly<{ name: string; type: string; description: string | null }>

/** The source refused the connection's login, or did before: what it answered, never its body (S41). */
type LoginRefusedRead = Readonly<{
  kind: 'LOGIN_REFUSED'
  system: SystemMessage | null
}>

/**
 * The dictionary's columns of each declared table it answered, by source, and in `missing` the
 * sources it answered without; a table in neither is one the source did not answer. `NOT_SERVED`:
 * the copy cannot read this source, so its dictionary was not asked.
 */
export type CopyColumns = DictionaryRead<readonly CopyColumn[]>

/** `CopyColumns`, with what each table holds told as `Columns`. */
export type DictionaryRead<Columns> =
  | Extract<SourceServed, { kind: 'NOT_SERVED' }>
  | LoginRefusedRead
  | Readonly<{
      kind: 'READ'
      columns: ReadonlyMap<string, Columns>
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
  const refused = discovered.find(({ failed }) => failed !== undefined && isRefusedLogin(failed))
  if (refused?.failed !== undefined) return { kind: 'LOGIN_REFUSED', system: refused.failed.system }
  const columns = new Map<string, readonly CopyColumn[]>()
  const missing = new Set<string>()
  for (const { declaration, columns: answered, failed } of discovered)
    if (answered !== null) columns.set(sourceOf(declaration), answered)
    else if (failed === undefined) missing.add(sourceOf(declaration))
  return { kind: 'READ', columns, missing }
}

/** Why a round cannot start: the source's code, and what it answered, never its body (S41). */
export type CopyRefused = Readonly<{
  kind: 'FAILED'
  code: TableSourceFailure['code']
  system: SystemMessage | null
}>

/** What the source answered, as a round keeps it: never its body (S41). */
export function systemMessageOf<
  Said extends Readonly<{ status: number | null; code: string | null; message: string | null }>,
>(
  native?: Said | null,
): { status: Said['status']; code: string | null; message: string | null } | null {
  if (native === undefined || native === null) return null
  return {
    status: native.status,
    code: native.code?.slice(0, SYSTEM_CODE_MAX) ?? null,
    message: native.message?.slice(0, SYSTEM_MESSAGE_MAX) ?? null,
  }
}

export function refusedBy(code: TableSourceFailure['code'], native?: Native | null): CopyRefused {
  return { kind: 'FAILED', code, system: systemMessageOf(native) }
}
