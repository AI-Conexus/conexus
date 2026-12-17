import type {
  PageAsk,
  TableColumn,
  TableDeclaration,
  TablePageRead,
  TableReach,
  TableReadFailed,
} from '@conexus/connectors'
import { listedOf } from '@conexus/connectors'
import type { PassDeps } from './tries.ts'
import { pageOf } from './tries.ts'

type Row = Extract<TablePageRead, { kind: 'PAGE' }>['rows'][number]

/** The table a removal list removes from, and its columns holding that table's key; undefined for any other table. */
export function removedFrom(reach: TableReach, table: TableDeclaration) {
  return listedOf(reach.connector.tables?.declared ?? [], table.name)
}

/**
 * For a page of a removal list, whether the source no longer has each row's key in the table the list
 * removes from. The list alone is no proof (a key is used again, or the row put back with its old
 * date), so the keys are read back by `KEYS`, whose short page the kit confirms with a count: an empty
 * answer by itself removes nothing. A row with no whole key stays.
 */
export async function absentOf(
  reach: TableReach,
  run: Readonly<{ table: TableDeclaration; columns: readonly TableColumn[]; stream: string }>,
  rows: readonly Row[],
  deps: PassDeps,
): Promise<Readonly<{ kind: 'ASKED'; absent: readonly boolean[] }> | TableReadFailed> {
  const removal = removedFrom(reach, run.table)
  const most = reach.connector.tables?.readTable?.keys
  if (removal === undefined || most === undefined) return { kind: 'ASKED', absent: [] }
  const target = removal.table
  const listed = removal.key.map((name) => run.columns.find((column) => column.name === name))
  const columns = target.key.flatMap((name, at) => {
    const column = listed[at]
    return column === undefined ? [] : [{ ...column, name }]
  })
  const keys = rows.map((row) => {
    const key = removal.key.map((name) => row[name])
    return key.every((cell): cell is string => typeof cell === 'string') ? key : null
  })
  const asked = [...new Map(keys.flatMap((key) => (key ? [[JSON.stringify(key), key]] : [])))]
  const present = new Set<string>()
  for (let start = 0; start < asked.length; start += most) {
    const values = asked.slice(start, start + most).map(([, key]) => key)
    const filter = { kind: 'KEYS' as const, columns: [...target.key], values }
    let after: PageAsk['after'] = null
    do {
      const ask = { ...reach, table: target, columns, filter, after }
      const { page } = await pageOf(ask, run.stream, deps)
      if (page.kind !== 'PAGE') return page
      for (const row of page.rows) present.add(JSON.stringify(target.key.map((name) => row[name])))
      after = page.next
    } while (after !== null)
  }
  const absent = keys.map((key) => key !== null && !present.has(JSON.stringify(key)))
  return { kind: 'ASKED', absent }
}
