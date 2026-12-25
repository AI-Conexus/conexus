// The dictionary of a kit connection as the lake copy reads it: the declared tables and, for an
// account with tables of its own, those the source lists.
import type { Connector, TableDeclaration } from '@conexus/connectors'
import {
  copiedDeclarationOf,
  discoverTables,
  isAccountTable,
  sourceOf,
  withAccountTables,
} from '@conexus/connectors'
import type { CopyColumns } from './copy-columns.ts'
import { copyColumnsOf } from './copy-columns.ts'
import type { CopyTable } from './copy-table.ts'
import { tableOf } from './copy-table.ts'

/** A marked table as the copy keeps it: its source, and the place kept when it was marked. */
export type CopyMarked = Readonly<{ source: string; place: string | null }>

/**
 * What a dictionary read asks of an account with tables of its own: the marked ones, which are
 * missing when the source no longer lists them, and whether their places alone are asked, as a round
 * does, or the whole account.
 */
export type CopyAsk = Readonly<{ marked: readonly CopyMarked[]; onlyMarked: boolean }>

/** An account's places are not known before they are asked, so its listing takes this many reads. */
const ACCOUNT_READS = 10

export function readsFor(tables: NonNullable<Connector['tables']>): number {
  const login = 1
  const probes = tables.served?.probes.length ?? 0
  const batches = Math.ceil(tables.declared.length / (tables.discover?.tables ?? 1))
  return login + probes + batches + (tables.account === undefined ? 0 : ACCOUNT_READS)
}

export function tablesOf(declared: readonly TableDeclaration[]): readonly CopyTable[] {
  return declared.map((table) => tableOf(table, declared))
}

/** What a marked table of an account says of itself, declared again with no call to the source. */
export function copiedIn(
  connector: Connector | undefined,
  { source, label }: Readonly<{ source: string; label: string }>,
): CopyTable | null {
  if (connector?.tables?.account === undefined) return null
  const declaration = copiedDeclarationOf(connector, source, label)
  return declaration === undefined
    ? null
    : { ...tableOf(declaration, [declaration]), account: true }
}

/**
 * The dictionary of a kit connection: its declared tables, and, for an account with tables of its
 * own, those the source lists, with a marked one it no longer lists as missing. A failed listing
 * says nothing of any table.
 */
export async function dictionaryIn(
  reach: Parameters<typeof discoverTables>[0],
  tables: NonNullable<Connector['tables']>,
  ask: CopyAsk | undefined,
): Promise<CopyColumns> {
  const { account } = tables
  if (account === undefined) return copyColumnsOf(await discoverTables(reach))
  const marked = ask?.marked ?? []
  const asked = marked.map(({ source, place }) => (place === null ? { source } : { source, place }))
  const listed = await withAccountTables(reach, ask?.onlyMarked === true ? asked : undefined)
  if (!('connector' in listed)) return { kind: 'UNAVAILABLE' }
  const discovered = await discoverTables(listed)
  const read = copyColumnsOf(discovered)
  if (read.kind !== 'READ') return read
  const found = new Map((listed.found ?? []).map((table) => [String(table.id), table]))
  const own: CopyTable[] = []
  const skipped = new Map<string, number>()
  for (const { declaration, skipped: left } of discovered) {
    const source = sourceOf(declaration)
    const table = found.get(source)
    if (table === undefined || !isAccountTable(declaration)) continue
    if (left !== undefined) skipped.set(source, left)
    const { path, place } = table
    own.push({ ...tableOf(declaration, [declaration]), account: true, path, place })
  }
  const declared = new Set(tables.declared.map(sourceOf))
  const gone = marked
    .map(({ source }) => source)
    .filter((source) => !found.has(source) && !declared.has(source))
  return { ...read, missing: new Set([...read.missing, ...gone]), tables: own, skipped }
}
