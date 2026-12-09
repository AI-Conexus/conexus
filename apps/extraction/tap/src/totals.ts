// The system's own count of a whole pass, asked before its first page and after its last: what a
// person compares the lake with. A count that fails gives no totals and never stops the copy.
import type {
  TableColumn,
  TableDeclaration,
  TableFilter,
  TableReach,
  TableReadFailed,
} from '@conexus/connectors'
import { tableCount } from '@conexus/connectors'
import type { Bookmark, Pass } from './messages.ts'

type Counted = Readonly<{ kind: 'COUNT'; rows: number }>

export type Counting = Readonly<{
  reach: TableReach
  table: TableDeclaration
  columns: readonly TableColumn[]
  /** The pass's tries of a call that cuts no row (`tried`). */
  retried: (read: () => Promise<Counted | TableReadFailed>) => Promise<Counted | TableReadFailed>
}>

/** One filter over all the parts of a pass: from the first part's `from` to the last one's `before`. */
function spanOf(filters: readonly TableFilter[]): TableFilter | undefined {
  const [first] = filters
  const last = filters.at(-1)
  if (first?.kind !== 'MONTHS' || last?.kind !== 'MONTHS') return first
  return { ...first, before: last.before }
}

/** Undefined for an operation's table, which has no count, for a pass with no part and for a count that failed. */
export async function systemRows(
  { reach, table, columns, retried }: Counting,
  filters: readonly TableFilter[],
): Promise<number | undefined> {
  const filter = spanOf(filters)
  if (filter === undefined || table.source.kind !== 'TABLE') return undefined
  const counted = await retried(() => tableCount({ ...reach, table, columns, filter }))
  return counted.kind === 'COUNT' ? counted.rows : undefined
}

/** What the finished bookmark says of a pass that counted before its first page. */
export async function sourceCounts(
  counting: Counting,
  { counted, version, filters }: Pass,
): Promise<Pick<Bookmark, 'source'>> {
  if (counted === undefined) return {}
  const after = await systemRows(counting, filters)
  return after === undefined ? {} : { source: { version, before: counted, after } }
}
