// The rows a copy's page and its count ask for: the table, the filter and the key read last, as Oracle reads them.
import type { TableColumnType, TableCountInput } from '@conexus/connector-sdk'

const NUMBER = /^-?\d+(\.\d+)?$/
const DAY = /^(\d{4}-\d{2}-\d{2})$/
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})$/

export function quoted(text: string): string {
  return `'${text.replaceAll("'", "''")}'`
}

/** A value as an Oracle literal of its column's type: the key read last, the saved point, or the start date. */
export function literalOf(type: TableColumnType, text: string): string {
  switch (type) {
    case 'bigint':
    case 'numeric':
      if (!NUMBER.test(text)) throw new Error(`Not a number: ${text}`)
      return text
    case 'date':
    case 'timestamp': {
      const [, day, time] = STAMP.exec(text) ?? DAY.exec(text) ?? []
      if (day === undefined) throw new Error(`Not a date: ${text}`)
      return time === undefined
        ? `TO_DATE(${quoted(day)}, 'YYYY-MM-DD')`
        : `TO_DATE(${quoted(`${day} ${time}`)}, 'YYYY-MM-DD HH24:MI:SS')`
    }
    case 'text':
      return quoted(text)
    case 'boolean':
    case 'json':
    case 'binary':
      throw new Error(`A ${type} column orders no page`)
    default:
      return type satisfies never
  }
}

/**
 * A key column, or its literal, as the page sorts and compares it. Oracle sorts text by `NLS_SORT`
 * (WEST_EUROPEAN in a Brazilian session) and compares it by `NLS_COMP` (bytes), so a row between the
 * two orders is in no page. By bytes in both, as Estuary's `source-oracle` (`buildScanQuery`).
 */
function ordered(type: TableColumnType, sql: string): string {
  return type === 'text' ? `NLSSORT(${sql}, 'NLS_SORT=BINARY')` : sql
}

/** The key's columns with the type the page reads each by. */
export function keyOf({ key, columns }: TableCountInput) {
  const types = new Map(columns.map(({ name, type }) => [name, type]))
  return key.map((name) => {
    const type = types.get(name) ?? 'text'
    return { type, sql: ordered(type, `T.${name}`) }
  })
}

/** After the last key read: the first key column's range first, so Oracle walks the primary key's index (P3, `STOPKEY`). */
function afterKey(input: TableCountInput, after: readonly string[]): string {
  const key = keyOf(input)
  const values = key.map(({ type }, at) => ordered(type, literalOf(type, after[at] ?? '')))
  const branches = key.map(({ sql }, at) =>
    [
      ...key.slice(0, at).map((before, i) => `${before.sql} = ${values[i]}`),
      `${sql} > ${values[at]}`,
    ].join(' AND '),
  )
  return `${key[0]?.sql} >= ${values[0]} AND (${branches.map((branch) => `(${branch})`).join(' OR ')})`
}

/** The keys asked, one `IN` list of the last column under each value of the ones before it. */
function keysSql(
  { columns, values }: Extract<TableCountInput['filter'], { kind: 'KEYS' }>,
  typeOf: (name: string) => TableColumnType,
): string {
  const last = columns.length - 1
  function literal(key: readonly string[], at: number) {
    return literalOf(typeOf(columns[at] ?? ''), key[at] ?? '')
  }
  const groups = Map.groupBy(values, (key) =>
    columns
      .slice(0, last)
      .map((name, at) => `T.${name} = ${literal(key, at)} AND `)
      .join(''),
  )
  const branches = [...groups].map(
    ([before, keys]) =>
      `(${before}T.${columns[last]} IN (${keys.map((key) => literal(key, last)).join(', ')}))`,
  )
  return `(${branches.join(' OR ')})`
}

function filterOf(input: TableCountInput): string | null {
  const { filter } = input
  if (filter.kind === 'ALL') return null
  function typeOf(name: string): TableColumnType {
    return input.columns.find((column) => column.name === name)?.type ?? 'date'
  }
  function sinceOf(column: string, after: string): string {
    return `T.${column} >= ${literalOf(typeOf(column), after)}`
  }
  if (filter.kind === 'SINCE') return sinceOf(filter.column, filter.after)
  if (filter.kind === 'KEYS') {
    const named = keysSql(filter, typeOf)
    const { since } = filter
    return since === undefined ? named : `${named} AND ${sinceOf(since.column, since.after)}`
  }
  const { column, from, before } = filter
  const since = from && `T.${column} >= ${literalOf('date', `${from}-01`)}`
  const until = before && `T.${column} < ${literalOf('date', `${before}-01`)}`
  if (since && until) return `${since} AND ${until}`
  // A part with no `from` takes the empty dates too, as Spark's first partition does.
  return since || (until && `(${until} OR T.${column} IS NULL)`)
}

/** The rows a page and its count both ask for. */
export function fromSql(input: TableCountInput): string {
  const where = [
    filterOf(input),
    input.after === null ? null : afterKey(input, input.after),
  ].filter((part) => part !== null)
  return `FROM ${input.table} T${where.length === 0 ? '' : ` WHERE ${where.join(' AND ')}`}`
}
