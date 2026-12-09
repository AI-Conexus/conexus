import type { TableDeclaration, TableFilter, TableReadFailed } from './tables.ts'
import type { TableReach } from './tables-call.ts'
import { called, PAGE_MISSING, UNREADABLE } from './tables-call.ts'

type ChildReach = TableReach & Readonly<{ table: TableDeclaration; since: string }>

type Page = Readonly<{ kind: 'PAGE'; keys: readonly string[]; more: boolean }> | TableReadFailed

/**
 * One page of parents after the last one read. As a table's page, a short or empty answer ends the
 * walk only when the count from the same place says no more follow. An answer that does not move
 * past the last parent would walk without end, so it is not read.
 */
async function parentsPage(reach: ChildReach, after: string | null): Promise<Page> {
  const parents = reach.table.childOf?.parents
  const limit = reach.connector.tables?.readTable?.page.rows
  if (parents === undefined || limit === undefined)
    throw new Error(`${reach.table.name} is no child of a source table`)
  const from = { since: reach.since, after }
  const read = await called(reach, parents.operation, { ...from, limit })
  if (read.kind !== 'READ') return read
  const { keys } = read.value
  if (keys.length > 0 && keys.at(-1) === after) return UNREADABLE
  if (keys.length === limit) return { kind: 'PAGE', keys, more: true }
  const counted = await called(reach, parents.count, from)
  if (counted.kind !== 'READ') return counted
  const more = counted.value.rows > keys.length
  return more && keys.length === 0 ? PAGE_MISSING : { kind: 'PAGE', keys, more }
}

/** Every parent that changed since the point. */
async function changedParents(reach: ChildReach): Promise<Page> {
  const keys: string[] = []
  for (;;) {
    const page = await parentsPage(reach, keys.at(-1) ?? null)
    if (page.kind !== 'PAGE') return page
    keys.push(...page.keys)
    if (!page.more) return { kind: 'PAGE', keys, more: false }
  }
}

/**
 * The filters a pass by change adds after its own: the rows of the parents that changed since
 * `since`, as many parents in each as the connector's
 * `KEYS` filter takes. `limited` is the start date of a table it limits: a row
 * a whole read would leave out does not come in by its parent.
 */
export async function childFilters(
  reach: TableReach & Readonly<{ table: TableDeclaration; since: string; limited: string | null }>,
): Promise<Readonly<{ kind: 'FILTERS'; filters: readonly TableFilter[] }> | TableReadFailed> {
  const { table, limited } = reach
  const { childOf, mode } = table
  if (childOf === undefined || mode.kind !== 'CHANGED')
    throw new Error(`${table.name} is no child read by change`)
  const most = reach.connector.tables?.readTable?.keys
  if (most === undefined) throw new Error(`${table.name} reads no source table`)
  const parents = await changedParents(reach)
  if (parents.kind !== 'PAGE') return parents
  const since = limited === null ? {} : { since: { column: mode.column, after: limited } }
  const filters: TableFilter[] = []
  for (let at = 0; at < parents.keys.length; at += most) {
    const values = parents.keys.slice(at, at + most).map((key) => [key])
    filters.push({ kind: 'KEYS', columns: [childOf.column], values, ...since })
  }
  return { kind: 'FILTERS', filters }
}
