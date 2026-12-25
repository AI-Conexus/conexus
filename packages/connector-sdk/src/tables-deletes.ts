import { z } from 'zod'
import { DeclarationRefused } from './refused.ts'
import { TableName } from './tables-treated.ts'

/**
 * How a row the source deleted leaves the lake; a whole read also removes what it did not bring,
 * whatever the kind. Parsed by `defineTables` and again at import, so a connector given as JSON or by `as` declares it too.
 */
export const TableDeletes = z.discriminatedUnion('kind', [
  // the rows a whole read did not bring leave: every round of a FULL table; the copy's whole read of a CHANGED one
  z.object({ kind: z.literal('WHOLE_READ') }).readonly(),
  // the rows the reread months did not bring leave each round: a WINDOW table only
  z.object({ kind: z.literal('REREAD') }).readonly(),
  // the source keeps the keys it deleted in `list`, another declared table read each round (Sankhya's
  // TGFCAB_EXC); a key there is only a candidate, which a copy asks the source about.
  // `key`: the list's columns that hold this table's key, in its order
  z
    .object({ kind: z.literal('LISTED'), list: TableName, key: z.array(z.string()).readonly() })
    .readonly(),
  // the source keeps the deleted row with a mark in `column`, and so does the lake
  z.object({ kind: z.literal('MARKED'), column: z.string() }).readonly(),
])
export type TableDeletes = z.infer<typeof TableDeletes>

/** The table's `deletes` as declared, or the refusal that names the table: a declaration given by JSON or `as` may lack it. */
export function deletesOf(name: string, deletes: unknown): TableDeletes {
  const parsed = TableDeletes.safeParse(deletes)
  if (!parsed.success)
    throw new DeclarationRefused(`${name} declares no way its deleted rows leave`)
  return parsed.data
}

/** What the list checks read of a table declaration, which imports this file. */
type Declared = Readonly<{
  name: TableName
  key: readonly string[]
  source: Readonly<{ kind: string }>
  deletes: TableDeletes
}>

/** The table a removal list removes from, and the list's columns holding its key; undefined when `list` is no list. */
export function listedOf<T extends Declared>(
  declared: readonly T[],
  list: TableName,
): Readonly<{ table: T; key: readonly string[] }> | undefined {
  for (const table of declared)
    if (table.deletes.kind === 'LISTED' && table.deletes.list === list)
      return { table, key: table.deletes.key }
  return undefined
}

/**
 * A removal list is a declared table read after the source table it removes from, by that table's
 * whole key, the one a copy asks the source with, and removes from that table alone: a copy reads in
 * this order, and a list asked about before its table is read removes the row of a key the source
 * used again in between.
 */
export function assertListed(declared: readonly Declared[]): void {
  const owners = new Map<TableName, TableName>()
  for (const [at, table] of declared.entries()) {
    const { deletes } = table
    if (deletes.kind !== 'LISTED') continue
    const list = declared.find((each) => each.name === deletes.list)
    if (list === undefined)
      throw new DeclarationRefused(`${deletes.list} removes from ${table.name}, not declared`)
    if (declared.indexOf(list) < at)
      throw new DeclarationRefused(
        `${list.name} is declared before ${table.name}, which it removes from`,
      )
    if (table.source.kind !== 'TABLE')
      throw new DeclarationRefused(
        `${list.name} removes from ${table.name}, which is no source table`,
      )
    if (deletes.key.length !== table.key.length)
      throw new DeclarationRefused(
        `${list.name} names ${deletes.key.length} of the key of ${table.name}`,
      )
    const other = owners.get(list.name)
    if (other !== undefined)
      throw new DeclarationRefused(`${list.name} is the removal list of ${other} and ${table.name}`)
    owners.set(list.name, table.name)
  }
}
