import { randomUUID } from 'node:crypto'
import type { CompanyId, ConnectionId, PersonId } from '@conexus/hub-api'
import { LakeCopyState } from '@conexus/hub-api'
import type { CommandTx } from '../../platform/database.ts'
import type { EditTx } from '../../platform/edit.ts'
import type { CopyColumn, CopyTable } from '../connectors/public.ts'
import { portugueseOf } from '../connectors/public.ts'
import { lakeTable } from './tables.ts'

export type Added = Readonly<{ declaration: CopyTable; source: string; name: string }>
export type CopyAt = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>
/** When the tables were marked and by whom; `by` is null for the Hub's own lists. */
export type Created = Readonly<{ at: Date; by: PersonId | null }>

/** The advisory lock every writer of a connection's copy holds. */
export function copyLock(connectionId: ConnectionId): string {
  return `conexus.lake-copy:${connectionId}`
}

async function insertRows(
  tx: CommandTx,
  at: CopyAt,
  add: readonly Added[],
  columns: ReadonlyMap<string, readonly CopyColumn[]>,
  created: Created,
) {
  for (const table of add)
    await tx.insert(lakeTable).values({
      id: randomUUID(),
      companyId: at.companyId,
      connectionId: at.connectionId,
      sourceTable: table.source,
      name: table.name,
      label: portugueseOf(table.declaration.label),
      columns: columns.get(table.source) ?? [],
      place: table.declaration.place ?? null,
      createdAt: created.at,
      createdBy: created.by,
    })
}

/** The rows a person's save marks, written only in the transaction of its edit. */
export async function addRows(
  tx: EditTx,
  at: CopyAt,
  add: readonly Added[],
  columns: ReadonlyMap<string, readonly CopyColumn[]>,
  created: Created,
) {
  await insertRows(tx, at, add, columns, created)
}

/**
 * The removal lists the Hub adds on its own, which no person marked: at its own clock, with no
 * column, since the next round reads the dictionary.
 */
export async function addHubLists(tx: CommandTx, at: CopyAt, lists: readonly Added[]) {
  await insertRows(tx, at, lists, new Map(), { at: new Date(), by: null })
}

type CopyRow = Readonly<{ interval: string; startDate: string | null; fullRead: string }>

/**
 * A connection's copy as a person decides it, which the list shows and a save is compared against.
 * A database's copy is made by its discovery, before anyone chose an interval: with no table marked,
 * nothing was chosen.
 */
export function copyStateOf(
  copy: CopyRow | undefined,
  tables: readonly Readonly<{ source: string; name: string }>[],
  database: boolean,
): LakeCopyState {
  const chosen = database && tables.length === 0 ? undefined : copy
  return LakeCopyState.parse({
    tables: tables.map(({ source, name }) => ({ source, name })),
    interval: chosen?.interval ?? null,
    startDate: chosen?.startDate ?? null,
    fullRead: chosen?.fullRead ?? null,
  })
}

/** Which table each declared removal list comes with: the list's source to the table's. */
export function removalListsOf(tables: readonly CopyTable[]): ReadonlyMap<string, string> {
  return new Map(
    tables.flatMap(({ source, removesFrom }) =>
      removesFrom === null ? [] : [[source, removesFrom] as const],
    ),
  )
}

/**
 * The one form of a copy that is compared: a removal list whose table is marked, and that stands
 * under the same name, is left out. It comes with that table and is no choice of its own, and it
 * could not be completed here: its name depends on the company's other names. A list under any other
 * name is a choice the author made, so it is compared and written.
 */
export function copyCanonicalOf(lists: ReadonlyMap<string, string>) {
  return (parts: Partial<LakeCopyState>, stands: LakeCopyState): Partial<LakeCopyState> => {
    if (parts.tables === undefined) return parts
    const marked = new Set(parts.tables.map(({ source }) => source))
    const standing = new Map(stands.tables.map(({ source, name }) => [source, name]))
    const tables = parts.tables.filter(
      ({ source, name }) => !(marked.has(lists.get(source) ?? '') && standing.get(source) === name),
    )
    return { ...parts, tables }
  }
}
