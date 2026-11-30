import type { Operation } from '@conexus/hub-api'
import { ATTEMPT_KEY_HEADER } from '@conexus/hub-api'
import { bodyOf, failureOf, HubFailure } from './failure.ts'
import type { CallVariables, Output } from './request.ts'
import { addressOf, Sent } from './request.ts'

const DEADLINE_MS = 10_000

export type HubClientOptions = {
  /** The Hub's origin; an operation's path is resolved against it. */
  baseUrl: string
  /** The transport, for a caller whose runtime has its own; absent, `globalThis.fetch`. */
  fetch?: typeof fetch
  /** `same-origin` when absent. */
  credentials?: NonNullable<RequestInit['credentials']>
}

export type CallOptions = {
  signal?: AbortSignal | undefined
  /** The whole answer's deadline: 10 s when absent, none when `null`. */
  deadlineMs?: number | null | undefined
}

export type HubClient = {
  /**
   * Sends `operation` and gives its success body, parsed with the operation's schema. Every other
   * end is a thrown `HubFailure`.
   */
  call<O extends Operation>(
    operation: O,
    variables: CallVariables<O>,
    options?: CallOptions,
  ): Promise<Output<O>>
}

function signalOf({ signal, deadlineMs = DEADLINE_MS }: CallOptions): AbortSignal {
  return AbortSignal.any([
    ...(deadlineMs === null ? [] : [AbortSignal.timeout(deadlineMs)]),
    ...(signal ? [signal] : []),
  ])
}

function requestOf(method: Operation['method'], sent: Sent): RequestInit {
  return {
    method,
    headers: {
      ...(sent.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(sent.attemptKey === undefined ? {} : { [ATTEMPT_KEY_HEADER]: sent.attemptKey }),
    },
    ...(sent.body === undefined ? {} : { body: JSON.stringify(sent.body) }),
  }
}

async function parsed(operation: Operation, response: Response): Promise<unknown> {
  if (!('body' in operation.success)) return undefined
  const result = operation.success.body.safeParse(await bodyOf(response))
  if (!result.success) throw new HubFailure('INTERNAL_UNEXPECTED', { cause: result.error })
  return result.data
}

export function createHubClient(client: HubClientOptions): HubClient {
  const { baseUrl, credentials = 'same-origin' } = client

  async function answerOf(url: URL, init: RequestInit): Promise<Response> {
    // Read at each call, so a page that replaces `fetch` later is still the one served.
    const transport = client.fetch ?? globalThis.fetch
    try {
      return await transport(url, init)
    } catch (cause) {
      throw new HubFailure('INTERNAL_UNEXPECTED', { cause })
    }
  }

  function call<O extends Operation>(
    operation: O,
    variables: CallVariables<O>,
    options?: CallOptions,
  ): Promise<Output<O>>
  async function call(
    operation: Operation,
    variables: unknown,
    options: CallOptions = {},
  ): Promise<unknown> {
    const sent = Sent.parse(variables ?? {})
    const response = await answerOf(new URL(addressOf(operation, sent), baseUrl), {
      ...requestOf(operation.method, sent),
      credentials,
      signal: signalOf(options),
    })
    if (!response.ok) throw await failureOf(response)
    return parsed(operation, response)
  }

  return { call }
}
