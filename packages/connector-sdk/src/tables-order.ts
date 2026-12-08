import type { TableColumn, TableColumnType } from './tables.ts'

type Row = Readonly<Record<string, string | null | undefined>>

/**
 * Whether the text `next` comes before `before` by bytes. Two characters past ASCII are not judged:
 * their order is the source's character set, which the kit does not know.
 */
function textGoesBack(before: string, next: string): boolean {
  let at = 0
  while (at < before.length && before[at] === next[at]) at++
  if (at === before.length) return false
  if (at === next.length) return true
  return next.charCodeAt(at) < Math.min(before.charCodeAt(at), 128)
}

function goesBack(type: TableColumnType | undefined, before: string, next: string): boolean {
  if (type === 'text') return textGoesBack(before, next)
  return (type === 'bigint' || type === 'numeric') && Number(next) < Number(before)
}

/**
 * Whether a source table's page came out of its key's order, `after` (the key it was asked after)
 * included: the next page starts after its last row, so rows between the two orders are in no page.
 */
export function outOfOrder(
  key: readonly string[],
  columns: readonly TableColumn[],
  after: readonly string[] | null,
  rows: readonly Row[],
): boolean {
  const types = new Map(columns.map(({ name, type }) => [name, type]))
  const first: Row = Object.fromEntries(key.map((name, at) => [name, after?.[at]]))
  // A date may keep an hour the page does not read, so two equal cells of it may not be equal in the
  // source: neither it nor a column after it is judged.
  const day = key.findIndex((name) => ['date', 'timestamp'].includes(types.get(name) ?? ''))
  const judged = day === -1 ? key : key.slice(0, day)
  return rows.some((row, at) => {
    const before = rows[at - 1] ?? first
    const name = judged.find((each) => row[each] !== before[each])
    if (name === undefined) return false
    const was = before[name]
    const is = row[name]
    return typeof was === 'string' && typeof is === 'string' && goesBack(types.get(name), was, is)
  })
}
