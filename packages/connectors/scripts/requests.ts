// The requests a connector sends, built by the kit's own path from its definition: no provider is
// called. The kit is that of the tree being checked.
import { isDeepStrictEqual } from 'node:util'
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
import { inputSamples } from './samples.ts'

export type Read = Sdk.Operation<unknown, unknown>
export type Table = NonNullable<Sdk.Connector['tables']>['declared'][number]

export type Kit = Pick<typeof Sdk, 'listInputNames' | 'readTablePage' | 'requestOf' | 'sessionOf'>
export const KIT: Kit = { listInputNames, readTablePage, requestOf, sessionOf }

const ACCOUNT = { ref: AccountRef.parse('conta-inventada'), label: 'x' }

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

type Sampled =
  /** `taken`: the read's schema takes this input, so a caller can send it. */
  { kind: 'BUILT'; request: Sdk.ProviderRequest; taken: boolean } | { kind: 'REFUSED'; why: string }

/** The request of an invented input, unparsed when the schema refuses it: then only its names count. */
function sampled(kit: Kit, operation: Read, input: unknown): Sampled {
  const request = accepted(() => requestFor(kit, operation, input))
  if (request !== null) return { kind: 'BUILT', request, taken: true }
  try {
    return { kind: 'BUILT', request: operation.request(input, ACCOUNT, new Date(0)), taken: false }
  } catch (error) {
    // An input the schema refuses proves nothing of the read; its fields count as not seen.
    return { kind: 'REFUSED', why: String(error) }
  }
}

function without(input: object, field: string): object {
  return Object.fromEntries(Object.entries(input).filter(([name]) => name !== field))
}

type Built = Extract<Sampled, { kind: 'BUILT' }>
type Samples = {
  built: Built[]
  /** The input fields that change nothing in any request built: what they send is not seen. */
  unseen: string[]
}

/** The requests of inputs with every field filled, one for each value or shape a field chooses. */
export function samplesOf(kit: Kit, operation: Read): Samples {
  const inputs = inputSamples(operation).map((input): object => Object(input))
  const made = inputs.map((input) => ({ input, sample: sampled(kit, operation, input) }))
  function changes(field: string): boolean {
    return made.some(({ input, sample }) => {
      if (!(field in input) || sample.kind === 'REFUSED') return false
      const less = sampled(kit, operation, without(input, field))
      return less.kind === 'REFUSED' || !isDeepStrictEqual(sample.request, less.request)
    })
  }
  const fields = [...new Set(inputs.flatMap((input) => Object.keys(input)))]
  return {
    built: made.flatMap(({ sample }) => (sample.kind === 'BUILT' ? [sample] : [])),
    unseen: fields.filter((field) => !changes(field)),
  }
}

/** The smallest request the read sends; null when it has nothing to probe with. */
export function probeOf(kit: Kit, operation: Read): Sdk.ProviderRequest | null {
  const input = probeInput(operation)
  return input === null ? null : requestFor(kit, operation, input)
}

/** The largest page the read declares. */
export type Largest =
  | { kind: 'NONE' }
  | { kind: 'REFUSED'; max: number }
  | { kind: 'SENT'; max: number; request: Sdk.ProviderRequest }
  /** It pages, and no request with its largest page can be built. */
  | { kind: 'UNKNOWN' }

export function largestPage(kit: Kit, operation: Read): Largest {
  const paging = operation.list?.paging ?? { kind: 'NONE' }
  const input = probeInput(operation)
  if (paging.kind === 'NONE') return { kind: 'NONE' }
  // A tree's own kit may page in a way this one does not have.
  if (!('limit' in paging) || input === null) return { kind: 'UNKNOWN' }
  const { limit, max } = paging
  const request = accepted(() => requestFor(kit, operation, { ...input, [limit]: max }))
  return request === null ? { kind: 'REFUSED', max } : { kind: 'SENT', max, request }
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
