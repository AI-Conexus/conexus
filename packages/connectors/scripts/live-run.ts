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
import {
  call,
  DEADLINE_MS,
  disconnect,
  renew,
  send,
  signIn,
  stopOf,
  Unreachable,
} from './live-session.ts'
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

/** One step alone: a system that does not answer stops this line and not the proof. */
async function step<T>(run: () => Promise<T>, stopped: (stop: Stop) => T): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error
    return stopped({ code: 'UNREACHABLE', status: null })
  }
}

/** The first page of a paged read as the kit asks it, the paging's `start` and all. */
function firstPage(operation: Operation<unknown, unknown>, input: unknown): unknown {
  const paging = operation.list?.paging
  if (paging === undefined || paging.kind === 'NONE') return input
  const asked = Input.parse(input)
  return pageInput(operation, asked, null, Number(asked[paging.limit] ?? paging.max))
}

/** The read's first page, then its second by the kit's own paging rule. */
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
    const stop = await step(
      async () => {
        const answered = await call(reading, operation, asked, `${name}-filter`)
        return answered.kind === 'OK' ? null : stopOf(answered)
      },
      (unreachable) => unreachable,
    )
    found.push({ part: 'filter', name, stop })
  }
  return found
}

async function reads(reading: Reading): Promise<readonly Observed[]> {
  const found: Observed[] = []
  const earlier = new Map<OperationId, unknown>()
  for (const operation of inProbeOrder(reading.connector)) {
    if (operation.class !== 'read') continue
    const probed = operation.probe(earlier)
    const seen = { part: 'read', name: operation.id, list: null } as const
    if (probed === null) {
      found.push({ ...seen, stop: 'NO_PROBE' })
      continue
    }
    const input = firstPage(operation, probed)
    const read = await step(
      () => readPages(reading, operation, input),
      (stop) => ({ seen: { ...seen, stop }, value: undefined }),
    )
    if (read.value !== undefined) earlier.set(operation.id, read.value)
    found.push(read.seen)
    if (read.seen.stop === null) found.push(...(await readFilters(reading, operation, input)))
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
  const listed = await step<Awaited<ReturnType<typeof discoverTables>> | Stop>(
    () => discoverTables(reach),
    (stop) => stop,
  )
  if ('code' in listed)
    return connector.tables.declared.map(({ name, label }) => ({
      part: 'table',
      name,
      label: portugueseOf(label),
      stop: listed,
      rows: 0,
      clashed: false,
    }))
  const found: TableSeen[] = []
  for (const { declaration, columns, failed } of listed) {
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
    const copied = await step(
      () => walk(reach, declaration, columns),
      (stop) => ({ stop, rows: 0, clashed: false }),
    )
    found.push({ ...seen, ...copied })
  }
  return found
}

/**
 * The whole proof of one connector: login, every read and filter, every table, renewal and logout.
 * The logout runs even when the proof stops in the middle.
 */
export async function observe(connector: Connector, deps: LiveDeps): Promise<readonly Observed[]> {
  const login = { part: 'login', name: connector.id } as const
  const signed = await step<Awaited<ReturnType<typeof signIn>>>(
    () => signIn(connector, deps),
    (stop) => stop,
  )
  if ('code' in signed) return [{ ...login, stop: signed }]
  const reading = { connector, deps, signed }
  const found: Observed[] = [{ ...login, stop: null }]
  const held = [signed.token]
  try {
    found.push(...(await reads(reading)), ...(await tables(reading)))
    const { check } = connector
    const input = firstPage(check, check.probe(new Map()))
    const stop = await step(
      () => renew(reading, held, input),
      (unreachable) => unreachable,
    )
    found.push({ part: 'renew', name: connector.id, stop })
  } finally {
    if (!deps.keepLogin) {
      const stop = await step(
        () => disconnect(reading, held),
        (unreachable) => unreachable,
      )
      found.push({ part: 'disconnect', name: connector.id, stop })
    }
  }
  return found
}
