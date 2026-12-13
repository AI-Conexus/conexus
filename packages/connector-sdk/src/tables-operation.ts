import { z } from 'zod'
import type { ListRead, Operation } from './operation.ts'
import { Instant, valueAt } from './operation.ts'
import type { Rows } from './rows.ts'
import { Rows as RowsSchema } from './rows.ts'
import type {
  ListPlace,
  TableColumnType,
  TableDetail,
  TableFilter,
  TablePosition,
  TableReadFailed,
  TableSource,
} from './tables.ts'
import { OPERATION_PAGE_BYTES } from './tables.ts'
import type { PageAsk, TablePageRead } from './tables-call.ts'
import { called, PAGE_MISSING, rowsAfter, UNREADABLE } from './tables-call.ts'

type Cell = string | null | undefined // undefined: not a value of the type

const DECIMAL = /^-?\d+(\.\d+)?$/
const WHOLE = /^-?\d+$/
const DAY = z.iso.date()
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const GONE = 404

function numberText(value: unknown, whole: boolean): Cell {
  if (typeof value === 'number') {
    const text = String(value)
    const fits = whole ? Number.isSafeInteger(value) : Number.isFinite(value)
    return fits && !text.includes('e') ? text : undefined
  }
  return typeof value === 'string' && (whole ? WHOLE : DECIMAL).test(value) ? value : undefined
}

function dayText(value: unknown): Cell {
  if (typeof value !== 'string') return undefined
  if (DAY.safeParse(value).success) return value
  return Instant.safeParse(value).success ? value.slice(0, 10) : undefined
}

/** A JSON value of an operation's row as its type's canonical text; null and an absent path are null. */
function cellOf(type: TableColumnType, value: unknown): Cell {
  if (value === null || value === undefined) return null
  switch (type) {
    case 'text':
      return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : undefined
    case 'numeric':
      return numberText(value, false)
    case 'bigint':
      return numberText(value, true)
    case 'boolean':
      return typeof value === 'boolean' ? String(value) : undefined
    case 'date':
      return dayText(value)
    case 'timestamp':
      return typeof value === 'string' && Instant.safeParse(value).success ? value : undefined
    case 'json':
      return JSON.stringify(value)
    case 'binary':
      return typeof value === 'string' && BASE64.test(value) ? value : undefined
    default:
      return type satisfies never
  }
}

type Source = Extract<TableSource, { kind: 'OPERATION' }>

/** The paging's inputs at a place: the offset or the cursor (the start's inputs at the first page), and the size. */
function placeOf(
  paging: ListRead['paging'],
  after: TablePosition | null,
  limit: number,
): Record<string, unknown> {
  if (paging.kind === 'OFFSET')
    return {
      [paging.offset]: after?.kind === 'OFFSET' ? after.offset : 0,
      [paging.limit]: Math.min(limit, paging.max),
    }
  if (paging.kind === 'CURSOR')
    return {
      ...(after?.kind === 'CURSOR' ? { [paging.cursor]: after.cursor } : paging.start),
      [paging.limit]: Math.min(limit, paging.max),
    }
  return {}
}

/** The input of an operation's page: the declaration's fixed input, the paging's place and size, and the change filter. */
function operationInputOf(
  ask: PageAsk,
  source: Source,
  operation: Operation<unknown, unknown>,
  limit: number,
): Record<string, unknown> {
  const list = operation.list
  if (list === undefined) throw new Error(`${operation.id} declares no list`)
  const place = placeOf(list.paging, ask.after, limit)
  return { ...source.input, ...place, ...changeOf(list, ask.filter) }
}

/** What a filter asks of the list's change inputs: since the point, or one window's start and end. */
function changeOf({ changed, window }: ListRead, filter: TableFilter): Record<string, string> {
  if (changed === null) return {}
  if (filter.kind === 'SINCE') return { [changed.input]: filter.after }
  if (filter.kind !== 'BETWEEN') return {}
  if (window === undefined) throw new Error(`A window asked of a list with none: ${changed.input}`)
  return { [changed.input]: filter.after, [window.before]: filter.before }
}

type Next = Readonly<{ kind: 'NEXT'; place: ListPlace | null }> | TableReadFailed

/** Where the walk goes after a page by the paging's own rule. An empty offset page ends only a list with no row: the page before it, or the page itself, said more follow. */
function nextOf(
  operation: Operation<unknown, unknown>,
  after: TablePosition | null,
  rows: Rows,
  rowsNext: number,
): Next {
  const paging = operation.list?.paging
  const more = rows.temMais
  if (paging === undefined || more === null) return UNREADABLE
  const start = after?.kind === 'OFFSET' ? after.offset : 0
  if (paging.kind === 'OFFSET' && rows.linhas.length === 0 && (more || start > 0))
    return PAGE_MISSING
  if (!more) return { kind: 'NEXT', place: null }
  switch (paging.kind) {
    case 'NONE':
      return UNREADABLE
    case 'OFFSET': {
      const offset = start + rows.linhas.length
      if (paging.ceiling !== null && offset >= paging.ceiling) return UNREADABLE
      return { kind: 'NEXT', place: { kind: 'OFFSET', offset, rows: rowsNext } }
    }
    case 'CURSOR':
      return rows.seguinte === undefined
        ? UNREADABLE
        : {
            kind: 'NEXT',
            place: {
              kind: 'CURSOR',
              cursor: rows.seguinte,
              at: new Date().toISOString(),
              rows: rowsNext,
            },
          }
    default:
      return paging satisfies never
  }
}

/** The most rows a page of this read asks: its paging's own, or the pass's ceiling when a 5xx or a deadline cut it lower. */
function rowsMax(paging: ListRead['paging'] | undefined, ceiling: number | undefined): number {
  const most = paging === undefined || paging.kind === 'NONE' ? 1 : paging.max
  return Math.min(most, ceiling ?? most)
}

/** A list row's cells by the declared columns; undefined when a cell is not a value of its type. */
function cellsOf(
  ask: PageAsk,
  row: Readonly<Record<string, unknown>>,
): Record<string, string | null> | undefined {
  const columns = ask.table.columns.kind === 'DECLARED' ? ask.table.columns.columns : ([] as const)
  const cells: [string, string | null][] = []
  for (const { name, type, path } of columns) {
    const cell = cellOf(type, valueAt(row, path))
    if (cell === undefined) return undefined
    cells.push([name, cell])
  }
  return Object.fromEntries(cells)
}

type KeyPage =
  | Readonly<{
      kind: 'ROWS'
      cells: readonly Record<string, string | null>[]
      within: ListPlace | null
    }>
  | Readonly<{ kind: 'GONE' }>
  | TableReadFailed

/**
 * One call of the detail for a key, from `within` in the key's own list: its rows as the table's
 * cells, and where that list goes next (null when the key's rows end). A detail with no list answers
 * the key's one row. GONE: the detail answers 404, the key having left the source between the list
 * and the read.
 */
async function keyPage(
  ask: PageAsk,
  detail: TableDetail,
  a: Readonly<{ key: string; within: ListPlace | null }>,
): Promise<KeyPage> {
  const { operation } = detail
  const paging = operation.list?.paging
  const limit = rowsMax(paging, undefined)
  const place = paging === undefined ? {} : placeOf(paging, a.within, a.within?.rows ?? limit)
  const done = await called(ask, operation, { ...place, [detail.input]: a.key })
  if (done.kind !== 'READ')
    return done.code === 'COPY_SOURCE_REFUSED' && done.system?.status === GONE
      ? { kind: 'GONE' }
      : done
  const { linhas } = done.value
  if (paging === undefined && linhas.length !== 1) return UNREADABLE
  const cells: Record<string, string | null>[] = []
  for (const row of linhas) {
    const read = cellsOf(ask, row)
    if (read === undefined) return UNREADABLE
    cells.push(read)
  }
  if (paging === undefined) return { kind: 'ROWS', cells, within: null }
  const next = nextOf(
    operation,
    a.within,
    done.value,
    rowsAfter(limit, cells, OPERATION_PAGE_BYTES, limit),
  )
  return next.kind === 'NEXT' ? { kind: 'ROWS', cells, within: next.place } : next
}

/**
 * The keys of a list page read by the detail, in order and one call at a time (0058), as the
 * table's rows; a key gone is skipped. A key whose own list has more pages ends the table's page
 * there, with a `DETAIL` place in that list. The next list page asks as many keys as fit its bytes at the width of the keys just read. A failure on the first call of an ask stops the page,
 * so the tap's tries repeat that call; a later one ends the page with the rows read and a `DETAIL`
 * place at the failed call, so neither the list nor a key already read is asked again (Airbyte
 * repeats the one request that failed).
 */
async function detailedPage(
  ask: PageAsk,
  a: Readonly<{
    detail: TableDetail
    keys: readonly string[]
    within: ListPlace | null
    list: ListPlace | null
    rows: number
    max: number
  }>,
): Promise<TablePageRead> {
  const read: Record<string, string | null>[] = []
  // Each key's rows, for the bytes the next list page asks by: a key, not a row, is what it counts.
  const perKey: (readonly Record<string, string | null>[])[] = []
  for (const [at, key] of a.keys.entries()) {
    const within = at === 0 ? a.within : null
    const page = await keyPage(ask, a.detail, { key, within })
    if (page.kind === 'GONE') continue
    const place = { kind: 'DETAIL' as const, keys: a.keys.slice(at), list: a.list, rows: a.rows }
    if (page.kind === 'FAILED') {
      if (at === 0) return { ...page, rows: a.rows }
      return { kind: 'PAGE', rows: read, next: { ...place, within } }
    }
    read.push(...page.cells)
    perKey.push(page.cells)
    if (page.within !== null)
      return { kind: 'PAGE', rows: read, next: { ...place, within: page.within } }
  }
  const rows = rowsAfter(a.rows, perKey, OPERATION_PAGE_BYTES, a.max)
  return { kind: 'PAGE', rows: read, next: a.list === null ? null : { ...a.list, rows } }
}

export async function operationPage(ask: PageAsk, source: Source): Promise<TablePageRead> {
  const { connector } = ask
  const operation = [...connector.operations, ...Object.values(connector.readDoor ?? {})].find(
    (each) => each.id === source.operation,
  )
  if (operation === undefined) throw new Error(`${source.operation} is no read of ${connector.id}`)
  const max = rowsMax(operation.list?.paging, ask.ceiling)
  const limit = Math.min(ask.after?.rows ?? max, max)
  const { detail } = source
  if (ask.after?.kind === 'DETAIL') {
    if (detail === undefined) throw new Error(`${source.operation} reads no detail`)
    return detailedPage(ask, { detail, ...ask.after, max })
  }
  const read = await called(ask, operation, operationInputOf(ask, source, operation, limit))
  if (read.kind !== 'READ') return { ...read, rows: limit }
  const answered = RowsSchema.safeParse(read.value)
  if (!answered.success) return UNREADABLE
  if (detail !== undefined) {
    const keys = answered.data.linhas.map((row) => valueAt(row, detail.field))
    if (!keys.every((key): key is string => typeof key === 'string')) return UNREADABLE
    const next = nextOf(operation, ask.after, answered.data, limit)
    if (next.kind !== 'NEXT') return next
    return detailedPage(ask, { detail, keys, within: null, list: next.place, rows: limit, max })
  }
  return listedPage(ask, operation, answered.data, { limit, max })
}

/** A list page whose rows are the table's: each row's cells, and the next page sized by their bytes. */
function listedPage(
  ask: PageAsk,
  operation: Operation<unknown, unknown>,
  listed: Rows,
  a: Readonly<{ limit: number; max: number }>,
): TablePageRead {
  const rows: Record<string, string | null>[] = []
  for (const row of listed.linhas) {
    const cells = cellsOf(ask, row)
    if (cells === undefined) return UNREADABLE
    rows.push(cells)
  }
  const sized = rowsAfter(a.limit, rows, OPERATION_PAGE_BYTES, a.max)
  const next = nextOf(operation, ask.after, listed, sized)
  return next.kind === 'NEXT' ? { kind: 'PAGE', rows, next: next.place } : next
}
