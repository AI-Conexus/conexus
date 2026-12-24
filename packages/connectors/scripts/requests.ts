// The requests a connector sends, built by the kit's own path from its definition: no provider is
// called. The kit is that of the tree being checked.
import type * as Sdk from '@conexus/connector-sdk'
import {
  AccountRef,
  listInputNames,
  readTablePage,
  requestOf,
  sessionOf,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Sent } from './parameters.ts'
import { sentBy } from './parameters.ts'

export type Read = Sdk.Operation<unknown, unknown>
type Table = NonNullable<Sdk.Connector['tables']>['declared'][number]

export type Kit = Pick<
  typeof Sdk,
  'listInputNames' | 'readTablePage' | 'requestOf' | 'sessionOf'
>
export const KIT: Kit = { listInputNames, readTablePage, requestOf, sessionOf }

const ACCOUNT = { ref: AccountRef.parse('conta-inventada'), label: 'x' }
const INSTANT = '2026-01-01T00:00:00Z'

export function inputSchema(operation: Read): z.core.JSONSchema.JSONSchema {
  return z.toJSONSchema(operation.input, { io: 'input', unrepresentable: 'any' })
}

type Json = z.core.JSONSchema.JSONSchema

function textSample({ format }: Json): string {
  if (format === 'date') return INSTANT.slice(0, 10)
  return format === undefined ? 'abc' : INSTANT
}

function numberSample({ minimum = 1 }: Json): number {
  return minimum
}

function listSample({ items }: Json): unknown[] {
  return [sampleOf((Array.isArray(items) ? items[0] : items) ?? true)]
}

function objectSample({ properties = {} }: Json): unknown {
  return Object.fromEntries(
    Object.entries(properties).map(([name, value]) => [name, sampleOf(value)]),
  )
}

const SAMPLES: Readonly<Record<string, (schema: Json) => unknown>> = {
  string: textSample,
  integer: numberSample,
  number: numberSample,
  boolean: () => true,
  array: listSample,
  object: objectSample,
}

/** A value of the kind a JSON schema asks, so a request shows the parameter that carries it. */
function sampleOf(schema: Json | boolean): unknown {
  if (typeof schema === 'boolean') return INSTANT
  const chosen = schema.const ?? schema.enum?.[0]
  if (chosen !== undefined) return chosen
  if (schema.anyOf?.[0] !== undefined) return sampleOf(schema.anyOf[0])
  const sample = SAMPLES[String(schema.type)]
  return sample === undefined ? INSTANT : sample(schema)
}

/** The request of an input as the Hub sends it: the read's own schema parses it first. */
function requestFor(kit: Kit, operation: Read, input: unknown): Sdk.ProviderRequest {
  return kit.requestOf(operation, input, ACCOUNT, new Date(0))
}

/** The same, or null when the read's schema or `request` refuses the input. */
function accepted(make: () => Sdk.ProviderRequest): Sdk.ProviderRequest | null {
  try {
    return make()
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error
    return null
  }
}

/** The input the read probes itself with, every earlier read having answered one row; or null. */
function probeInput(operation: Read): object | null {
  const answered = new Map(
    operation.from.map((id) => [id, { linhas: [{ id: 'abc' }], temMais: false }]),
  )
  const input = operation.probe(answered)
  return input !== null && typeof input === 'object' ? input : null
}

type Requests = {
  /** The smallest request the read sends; null when it has nothing to probe with. */
  probe: Sdk.ProviderRequest | null
  /** The probe and the request with every input field filled; the first names the read's route. */
  built: Sdk.ProviderRequest[]
  /** The request with every field was refused, so the optional parameters are not all seen. */
  unbuilt: boolean
}

export function requestsOf(kit: Kit, operation: Read): Requests {
  const input = probeInput(operation)
  const probe = input === null ? null : requestFor(kit, operation, input)
  // Unparsed on purpose: only the names it sends are read, and no sample passes every schema.
  const full = accepted(() =>
    operation.request(sampleOf(inputSchema(operation)), ACCOUNT, new Date(0)),
  )
  const built = [probe, full].filter((request) => request !== null)
  return { probe, built, unbuilt: full === null }
}

/** The largest page the read declares: its size, and the request, null when its own input refuses it. */
export type Largest = { max: number; request: Sdk.ProviderRequest | null }

export function largestPage(kit: Kit, operation: Read): Largest | null {
  const paging = operation.list?.paging
  const input = probeInput(operation)
  if (paging === undefined || !('limit' in paging) || input === null) return null
  const { limit, max } = paging
  return { max, request: accepted(() => requestFor(kit, operation, { ...input, [limit]: max })) }
}

/** The parameters that carry the read's paging, whatever the source calls them: those that change when a paging input does. */
export function pagingSent(kit: Kit, operation: Read): Sent[] {
  const { list } = operation
  const input = probeInput(operation)
  if (list === undefined || input === null) return []
  const before = sentBy(requestFor(kit, operation, input))
  const names = kit.listInputNames(list).filter((name) => name !== list.changed?.input)
  // A number for a place or a size, the largest page, and a text for a cursor: the schema takes one.
  const tried = [2, 'max' in list.paging ? list.paging.max : 1, 'conexus-page']
  return names.flatMap((name) =>
    tried.flatMap((value) => {
      const request = accepted(() => requestFor(kit, operation, { ...input, [name]: value }))
      return request === null
        ? []
        : sentBy(request).filter(
            (one) => !before.some((was) => was.name === one.name && was.value === one.value),
          )
    }),
  )
}

/** The first request a copy's round sends for a table, built by the kit's own read of it. */
export async function tableRequest(
  kit: Kit,
  connector: Sdk.Connector,
  table: Table,
): Promise<Sdk.ProviderRequest> {
  const sent: Sdk.ProviderRequest[] = []
  const held = { kind: 'TOKEN' as const, token: '', expiresAt: Number.MAX_SAFE_INTEGER }
  const source = {
    held,
    open: () => Promise.resolve(held),
    end: () => Promise.resolve(null),
  }
  await kit.readTablePage({
    connector,
    account: ACCOUNT,
    session: kit.sessionOf(source, () => 0),
    // The sender keeps the request and answers as a dead network: nothing leaves the process.
    send: (request) => {
      sent.push(request)
      return Promise.resolve({ kind: 'UNREACHABLE' })
    },
    signal: new AbortController().signal,
    table,
    columns: [],
    filter: { kind: 'ALL' },
    after: null,
  })
  const [first] = sent
  if (first === undefined) throw new Error('the kit sends no request for this table')
  return first
}
