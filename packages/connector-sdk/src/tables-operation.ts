import { z } from 'zod'
import type { ListRead, Operation } from './operation.ts'
import { Instant, instantText, valueAt } from './operation.ts'
import type { Rows } from './rows.ts'
import { Rows as RowsSchema } from './rows.ts'
import type { TableColumnType, TablePosition, TableReadFailed, TableSource } from './tables.ts'
import { OPERATION_PAGE_BYTES } from './tables.ts'
import type { PageAsk, TablePageRead } from './tables-call.ts'
import { called, PAGE_MISSING, rowsAfter, UNREADABLE } from './tables-call.ts'

type Cell = string | null | undefined // undefined: not a value of the type

const DECIMAL = /^-?\d+(\.\d+)?$/
const WHOLE = /^-?\d+$/
const DAY = z.iso.date()
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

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
      return typeof value === 'string' ? instantText(value) : undefined
    case 'json':
      return JSON.stringify(value)
    case 'binary':
      return typeof value === 'string' && BASE64.test(value) ? value : undefined
    default:
      return type satisfies never
  }
}

/** The input of an operation's page: the declaration's fixed input, the paging's place and size, and the change filter. */
function operationInputOf(
  ask: PageAsk,
  source: Extract<TableSource, { kind: 'OPERATION' }>,
  operation: Operation<unknown, unknown>,
  limit: number,
): Record<string, unknown> {
  const list = operation.list
  if (list === undefined) throw new Error(`${operation.id} declares no list`)
  const { paging, changed } = list
  const { after, filter } = ask
  const place: Record<string, unknown> = {}
  if (paging.kind === 'OFFSET') {
    place[paging.offset] = after?.kind === 'OFFSET' ? after.offset : 0
    place[paging.limit] = Math.min(limit, paging.max)
  } else if (paging.kind === 'CURSOR') {
    if (after?.kind === 'CURSOR') place[paging.cursor] = after.cursor
    else Object.assign(place, paging.start)
    place[paging.limit] = Math.min(limit, paging.max)
  } else if (paging.kind === 'LINK') {
    if (after?.kind === 'LINK') place[paging.link] = after.link
    place[paging.limit] = Math.min(limit, paging.max)
  } else if (paging.kind === 'PAGE') Object.assign(place, pagePlace(paging, after, limit))
  if (filter.kind === 'SINCE' && changed !== null) place[changed.input] = filter.after
  return { ...source.input, ...place }
}

/** A PAGE read's number and size at the place it is asked from. */
function pagePlace(
  paging: Extract<ListRead['paging'], { kind: 'PAGE' }>,
  after: TablePosition | null,
  limit: number,
): Record<string, number> {
  const offset = after?.kind === 'PAGE' ? after.offset : 0
  const size = pageSizeOf(paging.sizes, offset, limit)
  return { [paging.page]: offset / size + 1, [paging.size]: size }
}

/**
 * The size a PAGE read asks at `offset`: the largest accepted one at most `limit` whose pages land on
 * the offset, so a smaller page after a 5xx keeps the place. The smallest size divides every offset a
 * walk reaches when each size is a multiple of it, as provider lists of 10, 20, 50 and 100 are.
 */
export function pageSizeOf(sizes: readonly number[], offset: number, limit: number): number {
  const landing = sizes.filter((size) => offset % size === 0)
  const fits = landing.filter((size) => size <= limit)
  const size = fits.at(-1) ?? landing[0]
  if (size === undefined) throw new Error(`No page size lands on row ${offset}`)
  return size
}

type Next = Readonly<{ kind: 'NEXT'; place: TablePosition | null }> | TableReadFailed

/** A PAGE read's next place: the total ends it; an empty page short of the total is a page missing. */
function nextPage(
  paging: Extract<ListRead['paging'], { kind: 'PAGE' }>,
  ask: PageAsk,
  rows: Rows,
  asked: number,
  rowsNext: number,
): Next {
  if (rows.total === undefined) return UNREADABLE
  const offset = ask.after?.kind === 'PAGE' ? ask.after.offset : 0
  const size = pageSizeOf(paging.sizes, offset, asked)
  const reached = offset + size
  if (rows.linhas.length === 0 && offset < rows.total) return PAGE_MISSING
  if (reached >= rows.total) return { kind: 'NEXT', place: null }
  return { kind: 'NEXT', place: { kind: 'PAGE', offset: reached, rows: rowsNext } }
}

/** Where the walk goes after a page by the paging's own rule. An empty offset page ends only a list with no row: the page before it, or the page itself, said more follow. */
function nextOf(
  operation: Operation<unknown, unknown>,
  ask: PageAsk,
  rows: Rows,
  rowsNext: number,
): Next {
  const paging = operation.list?.paging
  const more = rows.temMais
  if (paging === undefined || more === null) return UNREADABLE
  const start = ask.after?.kind === 'OFFSET' ? ask.after.offset : 0
  if (paging.kind === 'OFFSET' && rows.linhas.length === 0 && (more || start > 0))
    return PAGE_MISSING
  if (!more) return { kind: 'NEXT', place: null }
  switch (paging.kind) {
    case 'NONE':
    case 'PAGE': // read by `nextPage`, by its total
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
    case 'LINK':
      return rows.seguinte === undefined
        ? UNREADABLE
        : { kind: 'NEXT', place: { kind: 'LINK', link: rows.seguinte, rows: rowsNext } }
    default:
      return paging satisfies never
  }
}

/** The most rows a page of this read asks: its paging's own, or the pass's ceiling when a 5xx or a deadline cut it lower. */
function rowsMax(paging: ListRead['paging'] | undefined, ceiling: number | undefined): number {
  const most =
    paging === undefined || paging.kind === 'NONE'
      ? 1
      : paging.kind === 'PAGE'
        ? (paging.sizes.at(-1) ?? 1)
        : paging.max
  return Math.min(most, ceiling ?? most)
}

/** The rows a page asks; a PAGE read asks one of its sizes, so a failure reports the rows it really asked. */
function limitOf(paging: ListRead['paging'] | undefined, ask: PageAsk, max: number): number {
  const wanted = Math.min(ask.after?.rows ?? max, max)
  if (paging?.kind !== 'PAGE') return wanted
  return pageSizeOf(paging.sizes, ask.after?.kind === 'PAGE' ? ask.after.offset : 0, wanted)
}

export async function operationPage(
  ask: PageAsk,
  source: Extract<TableSource, { kind: 'OPERATION' }>,
): Promise<TablePageRead> {
  const { connector } = ask
  const operation = [...connector.operations, ...Object.values(connector.readDoor ?? {})].find(
    (each) => each.id === source.operation,
  )
  if (operation === undefined) throw new Error(`${source.operation} is no read of ${connector.id}`)
  const paging = operation.list?.paging
  const max = rowsMax(paging, ask.ceiling)
  const limit = limitOf(paging, ask, max)
  const read = await called(ask, operation, operationInputOf(ask, source, operation, limit))
  if (read.kind !== 'READ') return { ...read, rows: limit }
  const answered = RowsSchema.safeParse(read.value)
  if (!answered.success) return UNREADABLE
  const columns = ask.table.columns.kind === 'DECLARED' ? ask.table.columns.columns : ([] as const)
  const rows: Record<string, string | null>[] = []
  for (const row of answered.data.linhas) {
    const cells: [string, string | null][] = []
    for (const { name, type, path } of columns) {
      const cell = cellOf(type, valueAt(row, path))
      if (cell === undefined) return UNREADABLE
      cells.push([name, cell])
    }
    rows.push(Object.fromEntries(cells))
  }
  const rowsNext = rowsAfter(limit, rows, OPERATION_PAGE_BYTES, max)
  const next =
    paging?.kind === 'PAGE'
      ? nextPage(paging, ask, answered.data, limit, rowsNext)
      : nextOf(operation, ask, answered.data, rowsNext)
  return next.kind === 'NEXT' ? { kind: 'PAGE', rows, next: next.place } : next
}
