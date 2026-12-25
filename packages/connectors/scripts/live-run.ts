// What a connector does against the real system, as facts: each step's stop, each read's pages and
// each table's rows. It keeps counts and codes, never a value of the answer, and it calls reads only.
import type { Connector, Operation, OperationId } from '@conexus/connectors'
import { inProbeOrder, listInputNames, pageInput, placeAfter, Rows } from '@conexus/connectors'
import { z } from 'zod'
import type { LiveDeps, Reading, Stop } from './live-session.ts'
import { call, disconnect, renew, signIn, step, stopOf } from './live-session.ts'
import type { TableSeen } from './live-tables.ts'
import { tables } from './live-tables.ts'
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
  | TableSeen

const Input = z.record(z.string(), z.unknown())
// What is counted of an answer: its rows, whatever each one is, and whether more follow.
const Listed = z.looseObject({
  linhas: z.array(z.unknown()),
  temMais: z.boolean().nullable().optional(),
})

type ReadSeen = Extract<Observed, { part: 'read' }>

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
  if ('code' in signed) {
    const { open, ...stop } = signed
    const stopped: Observed[] = [{ ...login, stop }]
    // A failed proof leaves no grant alive, `--keep-login` or not.
    if (open === undefined) return stopped
    const ended = await step(
      () => disconnect({ connector, deps, signed: open }, [open.token]),
      (unreachable) => unreachable,
    )
    return [...stopped, { part: 'disconnect', name: connector.id, stop: ended }]
  }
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
