import type {
  Connector,
  Credential,
  ProviderAnswer,
  ProviderSend,
  Session,
  TableSendFailure,
} from '@conexus/connectors'
import {
  openSession,
  parseJson,
  responseHeaders,
  sessionOf,
  toRequest,
  waitOf,
} from '@conexus/connectors'

const REDACTED = '[redacted]'

/** What fetch documents for a provider out of reach: the network or a refused redirect (TypeError), or an abort. */
function isUnreachable(error: unknown): boolean {
  return (
    error instanceof TypeError || (error instanceof DOMException && error.name === 'AbortError')
  )
}

/** The request's own deadline ended, as `AbortSignal.timeout` documents it. */
function isTimedOut(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'TimeoutError'
}

function redacted(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret !== '')
    .flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)])
    .reduce((safe, secret) => safe.replaceAll(secret, REDACTED), text)
}

/**
 * The kit's request sent to the connector's origin, read as the connector declares its numbers. Every
 * answer loses the credential's values before it is read, as the Hub's reads do (`wire.ts`): the
 * Sankhya refuses at HTTP 200, and a refusal's message reaches the result file. A request that
 * outlasts `timeoutMs`, the body read included, ends as `DEADLINE`.
 */
export function senderOf(
  connector: Connector,
  a: Readonly<{
    fetch: typeof fetch
    credential: Credential
    now: () => number
    timeoutMs: number
  }>,
): ProviderSend<TableSendFailure> {
  const secrets = Object.values(a.credential)
  return async (request, { token, signal }): Promise<ProviderAnswer | TableSendFailure> => {
    let response: Response
    let text: string
    try {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(a.timeoutMs)])
      response = await a.fetch(toRequest(connector, request, token), { signal: deadline })
      text = await response.text()
    } catch (error) {
      if (isTimedOut(error)) return { kind: 'DEADLINE' }
      if (isUnreachable(error)) return { kind: 'UNREACHABLE' }
      throw error
    }
    const { status } = response
    const read = bodyOf(text, status, redacted(text, secrets), connector)
    if (read === UNREAD) return { kind: 'UNREADABLE' }
    const wait = waitOf(connector, status, response.headers, read, a.now())
    const headers = responseHeaders(response.headers, (value) => redacted(value, secrets))
    return {
      status,
      body: read,
      ...(wait.kind === 'NONE' ? {} : { retryAfterMs: wait.ms }),
      ...(headers === undefined ? {} : { headers }),
    }
  }
}

const UNREAD = Symbol('unread')

/** The body as JSON, read as the connector declares its numbers; text that is not JSON is the body itself outside 2xx, and a 2xx of it is unread. */
function bodyOf(text: string, status: number, safe: string, connector: Connector): unknown {
  if (text === '') return undefined
  try {
    return parseJson(safe, connector.numbers)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return status >= 200 && status < 300 ? UNREAD : safe
  }
}

type Opened = Readonly<{ kind: 'AUTH_REFUSED' }>

/**
 * The session of the run's credential. A login by fields signs in and renews by itself (shareable,
 * 0077); of an OAuth login the tap gets only the access key the Hub renewed at the round's start
 * (`access`, as the seal names it) and never renews it, so a run reads for as long as that key lives.
 */
export function sessionFor(
  connector: Connector,
  a: Readonly<{ credential: Credential; send: ProviderSend<TableSendFailure>; now: () => number }>,
): Session<Readonly<{ kind: string }>> {
  const { auth } = connector
  if (auth.kind === 'client_credentials')
    return openSession({ auth, credential: a.credential, send: a.send, now: a.now })
  const access = a.credential.access
  return sessionOf<Opened>(
    {
      held:
        access === undefined
          ? null
          : { kind: 'TOKEN', token: access, expiresAt: Number.MAX_SAFE_INTEGER },
      open: async () => ({ kind: 'AUTH_REFUSED' }),
      end: async () => undefined,
    },
    a.now,
  )
}
