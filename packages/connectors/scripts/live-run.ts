// What a connector does against the real system, as facts: each step's stop, each read's pages and
// each table's rows. It keeps counts and codes, never a value of the answer, and it calls reads only.
import type {
  Connector,
  Operation,
  OperationId,
  ProviderRequest,
  TableDeclaration,
  TableReach,
} from '@conexus/connectors'
import {
  discoverTables,
  inProbeOrder,
  listInputNames,
  pageInput,
  placeAfter,
  portugueseOf,
  Rows,
  readTablePage,
  sessionOf,
} from '@conexus/connectors'
import { z } from 'zod'
import type { LiveDeps, Reading, Stop } from './live-session.ts'
import { call, DEADLINE_MS, disconnect, renew, send, signIn, stopOf } from './live-session.ts'
import { inputSchema, listedValues } from './samples.ts'

export type { LiveDeps, Login, Stop } from './live-session.ts'

type Json = z.core.JSONSchema.JSONSchema

export type ListSeen = Readonly<{
  paged: boolean
  first: number
  second: number | null
  ended: boolean
  repeated: boolean
}>

export type Observed =
  | Readonly<{ part: 'login' | 'renew' | 'disconnect'; name: string; stop: Stop | null | 'NONE' }>
  | Readonly<{ part: 'read'; name: string; stop: Stop | null | 'NO_PROBE'; list: ListSeen | null }>
  | Readonly<{ part: 'filter'; name: string; stop: Stop | null | 'NO_VALUE' }>
  | Readonly<{
      part: 'table'
      name: string
      label: string
      stop: Stop | null
      rows: number
      clashed: boolean
    }>

const MOST_PAGES = 1000

const Input = z.record(z.string(), z.unknown())
// What is counted of an answer: its rows, whatever each one is, and whether more follow.
const Listed = z.looseObject({
  linhas: z.array(z.unknown()),
  temMais: z.boolean().nullable().optional(),
})

type ReadSeen = Extract<Observed, { part: 'read' }>

/** The read as its probe asks it, then its second page by the kit's own paging rule. */
async function readPages(
  reading: Reading,
  operation: Operation<unknown, unknown>,
  input: unknown,
): Promise<Readonly<{ seen: ReadSeen; value: unknown }>> {
  const seen = { part: 'read', name: operation.id } as const
  const first = await call(reading, operation, input, `${operation.id}-1`)
  if (first.kind !== 'OK')
    return { seen: { ...seen, stop: stopOf(first), list: null }, value: undefined }
  const answered = Listed.safeParse(first.value)
  if (!answered.success) return { seen: { ...seen, stop: null, list: null }, value: first.value }
  const rows = answered.data.linhas
  const paging = operation.list?.paging
  const one = { first: rows.length, second: null, repeated: false }
  // A read with no paging answers its rows once, and says whether more follow.
  if (paging === undefined || paging.kind === 'NONE') {
    const list = { ...one, paged: false, ended: answered.data.temMais !== true }
    return { seen: { ...seen, stop: null, list }, value: first.value }
  }
  const asked = Input.parse(input)
  const size = Number(asked[paging.limit] ?? paging.max)
  const next = placeAfter(operation, null, Rows.parse(first.value), size)
  if (next.kind === 'FAILED') {
    const stop = { code: next.code, status: null }
    return { seen: { ...seen, stop, list: null }, value: first.value }
  }
  if (next.place === null) {
    const list = { ...one, paged: true, ended: true }
    return { seen: { ...seen, stop: null, list }, value: first.value }
  }
  const again = pageInput(operation, asked, next.place, size)
  const second = await call(reading, operation, again, `${operation.id}-2`)
  if (second.kind !== 'OK')
    return { seen: { ...seen, stop: stopOf(second), list: null }, value: first.value }
  const following = Listed.safeParse(second.value).data
  const more = following?.linhas ?? []
  const before = new Set(rows.map((row) => JSON.stringify(row)))
  const list = {
    paged: true,
    first: rows.length,
    second: more.length,
    ended: following?.temMais === false,
    repeated: more.some((row) => before.has(JSON.stringify(row))),
  }
  return { seen: { ...seen, stop: null, list }, value: first.value }
}

/**
 * The value a filter is asked with: the person's, a listed value of the input, or `true`; never a
 * guess. An input that is no plain value takes only the person's, written as JSON.
 */
function filterValue(schema: Json | boolean, given: string | undefined): unknown {
  const type = typeof schema === 'boolean' ? undefined : schema.type
  const scalar = type === 'string' || type === 'integer' || type === 'number' || type === 'boolean'
  if (given !== undefined) return type === 'string' ? given : z.json().parse(JSON.parse(given))
  if (type === 'boolean') return true
  return scalar ? listedValues(schema)[0] : undefined
}

/** Every input of a read that neither its probe nor its paging fills. */
async function readFilters(
  reading: Reading,
  operation: Operation<unknown, unknown>,
  input: unknown,
): Promise<readonly Observed[]> {
  const schema = inputSchema(operation)
  const filled = new Set([
    ...Object.keys(Object(input)),
    ...(operation.list === undefined ? [] : listInputNames(operation.list)),
  ])
  const found: Observed[] = []
  for (const [field, property] of Object.entries(schema.properties ?? {})) {
    if (filled.has(field)) continue
    const name = `${operation.id}.${field}`
    const value = filterValue(property, reading.deps.filters[name])
    const asked = { ...Object(input), [field]: value }
    // A value the read's own input refuses says nothing of the system.
    if (value === undefined || !operation.input.safeParse(asked).success) {
      found.push({ part: 'filter', name, stop: 'NO_VALUE' })
      continue
    }
    const answered = await call(reading, operation, asked, `${name}-filter`)
    found.push({ part: 'filter', name, stop: answered.kind === 'OK' ? null : stopOf(answered) })
  }
  return found
}

async function reads(reading: Reading): Promise<readonly Observed[]> {
  const found: Observed[] = []
  const earlier = new Map<OperationId, unknown>()
  for (const operation of inProbeOrder(reading.connector)) {
    if (operation.class !== 'read') continue
    const input = operation.probe(earlier)
    if (input === null) {
      found.push({ part: 'read', name: operation.id, stop: 'NO_PROBE', list: null })
      continue
    }
    const { seen, value } = await readPages(reading, operation, input)
    if (value !== undefined) earlier.set(operation.id, value)
    found.push(seen)
    if (seen.stop === null) found.push(...(await readFilters(reading, operation, input)))
  }
  return found
}

type TableSeen = Extract<Observed, { part: 'table' }>

/**
 * A table read whole, counted as the lake keeps it: one row a key. A page may bring a row again;
 * the same key with other values is what the copy would lose.
 */
async function walk(
  reach: TableReach,
  table: TableDeclaration,
  columns: NonNullable<Awaited<ReturnType<typeof discoverTables>>[number]['columns']>,
): Promise<Readonly<{ stop: Stop | null; rows: number; clashed: boolean }>> {
  const kept = new Map<string, string>()
  let rows = 0
  let clashed = false
  let after: Parameters<typeof readTablePage>[0]['after'] = null
  for (let pages = 0; pages < MOST_PAGES; pages++) {
    const page = await readTablePage({ ...reach, table, columns, filter: { kind: 'ALL' }, after })
    if (page.kind === 'FAILED')
      return { stop: { code: page.code, status: page.system?.status ?? null }, rows, clashed }
    for (const row of page.rows) {
      if (table.key.length === 0) {
        rows += 1
        continue
      }
      const key = JSON.stringify(table.key.map((column) => row[column]))
      const whole = JSON.stringify(row)
      const held = kept.get(key)
      if (held === undefined) rows += 1
      clashed = clashed || (held !== undefined && held !== whole)
      kept.set(key, whole)
    }
    if (page.next === null) return { stop: null, rows, clashed }
    after = page.next
  }
  return { stop: { code: 'NEVER_ENDS', status: null }, rows, clashed }
}

/** Every declared table, copied whole through the kit's own table read. */
async function tables({ connector, deps, signed }: Reading): Promise<readonly TableSeen[]> {
  if (connector.tables === undefined) return []
  let asked = 0
  const reach: TableReach = {
    connector,
    account: { ref: signed.ref },
    signal: AbortSignal.timeout(MOST_PAGES * DEADLINE_MS),
    session: sessionOf<Readonly<{ kind: 'AUTH_REFUSED' }>>(
      {
        held: { kind: 'TOKEN', token: signed.token, expiresAt: Number.MAX_SAFE_INTEGER },
        open: async () => ({ kind: 'AUTH_REFUSED' }),
        end: async () => undefined,
      },
      () => deps.now().getTime(),
    ),
    async send(request: ProviderRequest, { token }) {
      const answer = await send(connector, deps, request, token)
      asked += 1
      deps.keep(`table-${asked}`, answer)
      return answer
    },
  }
  const found: TableSeen[] = []
  for (const { declaration, columns, failed } of await discoverTables(reach)) {
    const seen = {
      part: 'table',
      name: declaration.name,
      label: portugueseOf(declaration.label),
    } as const
    if (columns === null) {
      const stop = { code: failed?.code ?? 'NOT_IN_SOURCE', status: failed?.system?.status ?? null }
      found.push({ ...seen, stop, rows: 0, clashed: false })
      continue
    }
    found.push({ ...seen, ...(await walk(reach, declaration, columns)) })
  }
  return found
}

/** The whole proof of one connector: login, every read and filter, every table, renewal and logout. */
export async function observe(connector: Connector, deps: LiveDeps): Promise<readonly Observed[]> {
  const signed = await signIn(connector, deps)
  const login = { part: 'login', name: connector.id } as const
  if ('code' in signed) return [{ ...login, stop: signed }]
  const reading = { connector, deps, signed }
  const found: Observed[] = [{ ...login, stop: null }]
  found.push(...(await reads(reading)), ...(await tables(reading)))
  found.push({ part: 'renew', name: connector.id, stop: await renew(reading) })
  if (!deps.keepLogin)
    found.push({ part: 'disconnect', name: connector.id, stop: await disconnect(reading) })
  return found
}
