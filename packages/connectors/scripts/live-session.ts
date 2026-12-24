// The way into the real system and out of it: each request only to an allowed address, the login,
// the renewal and the logout.
import type { Connector, Operation, ProviderAnswer } from '@conexus/connectors'
import {
  AccountRef,
  authorizeUrl,
  codeRequest,
  isOk,
  loggedOutBy,
  logoutRequest,
  parseJson,
  readGrant,
  readToken,
  refreshRequest,
  requestOf,
  responseHeaders,
  revokeRequest,
  tokenRequest,
  toRequest,
} from '@conexus/connectors'
import type { z } from 'zod'
import { Refused } from './facts.ts'

type Json = z.core.JSONSchema.JSONSchema

export type Stop = Readonly<{ code: string; status: number | null }>

export type Login =
  | Readonly<{ kind: 'credential'; credential: Readonly<Record<string, string>> }>
  | Readonly<{
      kind: 'oauth'
      app: Readonly<{ clientId: string; clientSecret: string }>
      redirectUri: string
      // Takes the person through the system's login page and gives back the code it returned.
      consent(page: URL, state: string): Promise<string>
      verifier: string
      challenge: string
    }>

export type LiveDeps = Readonly<{
  fetch(request: Request): Promise<Response>
  origins: readonly string[] // the addresses the scope card allowed
  login: Login
  filters: Readonly<Record<string, string>> // `<read>.<input>` → the value to send
  keep(name: string, answer: ProviderAnswer): void // a read's real body, kept outside the repository
  keepLogin: boolean
  now(): Date
}>

/** The deadline of one request, as the copy gives it. */
export const DEADLINE_MS = 120_000

function originAllowed(deps: LiveDeps, url: string): void {
  const { origin } = new URL(url)
  if (!deps.origins.some((one) => new URL(one).origin === origin))
    throw new Refused(`${origin} is not an address facts.json allows: nothing was sent to it`)
}

/** One request of the connector, only to an allowed address. The body comes back and nothing prints it. */
export async function send(
  connector: Connector,
  deps: LiveDeps,
  request: Parameters<typeof toRequest>[1],
  token: string | null,
): Promise<ProviderAnswer> {
  const built = toRequest(connector, request, token)
  originAllowed(deps, built.url)
  const response = await deps.fetch(
    new Request(built, { signal: AbortSignal.timeout(DEADLINE_MS) }),
  )
  const text = await response.text()
  const headers = responseHeaders(response.headers, (value) => value)
  return {
    status: response.status,
    body: text === '' ? undefined : (parseJson(text, connector.numbers) as Json),
    ...(headers === undefined ? {} : { headers }),
  }
}

export type Signed = Readonly<{ token: string; refresh: string | null; ref: AccountRef | null }>

export function stopOf(
  failed: Readonly<{ kind: string; native?: { status: number } | null }>,
): Stop {
  return { code: failed.kind, status: failed.native?.status ?? null }
}

export async function signIn(connector: Connector, deps: LiveDeps): Promise<Signed | Stop> {
  const { auth, account } = connector
  const { login } = deps
  if (auth.kind === 'client_credentials' && login.kind === 'credential') {
    const answer = await send(connector, deps, tokenRequest(auth, login.credential), null)
    const token = readToken(auth, answer)
    return token.kind === 'OK'
      ? { token: token.accessToken, refresh: null, ref: null }
      : stopOf(token)
  }
  if (auth.kind !== 'oauth2_code' || login.kind !== 'oauth')
    throw new Refused(`the keys file does not fit ${connector.id}'s login`)
  const state = 'connector.live'
  const page = authorizeUrl(auth, {
    clientId: login.app.clientId,
    redirectUri: login.redirectUri,
    state,
    challenge: login.challenge,
  })
  originAllowed(deps, page.href)
  const code = await login.consent(page, state)
  const exchange = codeRequest(auth, login.app, {
    code,
    redirectUri: login.redirectUri,
    verifier: login.verifier,
  })
  const granted = readGrant(auth, await send(connector, deps, exchange, null))
  if (granted.kind !== 'OK') return stopOf(granted)
  const signed = { token: granted.accessToken, refresh: granted.refreshToken }
  if (account.kind === 'none') return { ...signed, ref: null }
  const who = await send(
    connector,
    deps,
    { method: 'GET', path: account.who.path, query: {}, body: undefined },
    signed.token,
  )
  const reported = account.who.answer.safeParse(who.body)
  return isOk(who.status) && reported.success
    ? { ...signed, ref: AccountRef.parse(reported.data.ref) }
    : { code: 'NO_ACCOUNT', status: who.status }
}

export type Reading = Readonly<{
  connector: Connector
  deps: LiveDeps
  signed: Signed
}>

export async function call(
  { connector, deps, signed }: Reading,
  operation: Operation<unknown, unknown>,
  input: unknown,
  name: string,
) {
  const request = requestOf(operation, input, { ref: signed.ref }, deps.now())
  const answer = await send(connector, deps, request, signed.token)
  deps.keep(name, answer)
  return operation.answer(answer)
}

/** A new key from the login, then the connector's check with it. */
export async function renew({ connector, deps, signed }: Reading): Promise<Stop | null | 'NONE'> {
  const { auth, check } = connector
  const { login } = deps
  let token: string
  if (auth.kind === 'client_credentials' && login.kind === 'credential') {
    const answer = readToken(
      auth,
      await send(connector, deps, tokenRequest(auth, login.credential), null),
    )
    if (answer.kind !== 'OK') return stopOf(answer)
    token = answer.accessToken
  } else {
    if (auth.kind !== 'oauth2_code' || login.kind !== 'oauth' || signed.refresh === null)
      return 'NONE'
    const request = refreshRequest(auth, login.app, signed.refresh)
    const granted = readGrant(auth, await send(connector, deps, request, null))
    if (granted.kind !== 'OK') return stopOf(granted)
    token = granted.accessToken
  }
  const input = check.probe(new Map())
  const answered = await call(
    { connector, deps, signed: { ...signed, token } },
    check,
    input,
    'renewed',
  )
  return answered.kind === 'OK' ? null : stopOf(answered)
}

export async function disconnect({
  connector,
  deps,
  signed,
}: Reading): Promise<Stop | null | 'NONE'> {
  const { auth } = connector
  if (auth.kind === 'client_credentials') {
    const request = logoutRequest(auth)
    if (request === null) return 'NONE'
    const answer = await send(connector, deps, request, signed.token)
    return loggedOutBy(auth, answer) ? null : { code: 'NOT_LOGGED_OUT', status: answer.status }
  }
  if (deps.login.kind !== 'oauth' || signed.ref === null) return 'NONE'
  const request = revokeRequest(auth, {
    accountRef: signed.ref,
    clientId: deps.login.app.clientId,
  })
  if (request === null) return 'NONE'
  const answer = await send(connector, deps, request, signed.token)
  return isOk(answer.status) ? null : { code: 'NOT_REVOKED', status: answer.status }
}
