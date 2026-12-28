// The way into the real system and out of it: each request only to an allowed address, the login,
// the renewal and the logout.
import { randomBytes } from 'node:crypto'
import type { Connector, Operation, ProviderAnswer } from '@conexus/connectors'
import {
  AccountRef,
  authorizeUrl,
  codeRequest,
  isOk,
  keyRequest,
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
import { Refused } from './facts.ts'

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

/** The system gave no answer: the network failed or the deadline passed. */
export class Unreachable extends Error {}

/** One step alone: a system that does not answer stops this line and not the proof. */
export async function step<T>(run: () => Promise<T>, stopped: (stop: Stop) => T): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error
    return stopped({ code: 'UNREACHABLE', status: null })
  }
}

/** A body that is no JSON, as an error page of a gateway, reads as no body: the status says what it was. */
function bodyOf(text: string, numbers: Connector['numbers']): ProviderAnswer['body'] {
  if (text === '') return undefined
  try {
    return parseJson(text, numbers)
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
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
  const { status, headers, text } = await exchanged(deps, built)
  const kept = responseHeaders(headers, (value) => value)
  return {
    status,
    body: bodyOf(text, connector.numbers),
    ...(kept === undefined ? {} : { headers: kept }),
  }
}

async function exchanged(deps: LiveDeps, built: Request) {
  try {
    const response = await deps.fetch(
      new Request(built, { signal: AbortSignal.timeout(DEADLINE_MS) }),
    )
    return { status: response.status, headers: response.headers, text: await response.text() }
  } catch (error) {
    // `fetch` rejects a dead network with a TypeError and the deadline with a DOMException.
    if (error instanceof TypeError || error instanceof DOMException) throw new Unreachable()
    throw error
  }
}

export type Signed = Readonly<{ token: string; refresh: string | null; ref: AccountRef | null }>

export function stopOf(
  failed: Readonly<{ kind: string; native?: { status: number } | null }>,
): Stop {
  return { code: failed.kind, status: failed.native?.status ?? null }
}

/** Why the login stopped; `open` holds a grant the system had already given, to be revoked. */
export type Unsigned = Stop & Readonly<{ open?: Signed }>

export async function signIn(connector: Connector, deps: LiveDeps): Promise<Signed | Unsigned> {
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
  const state = randomBytes(16).toString('base64url')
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
  let granted = readGrant(auth, await send(connector, deps, exchange, null))
  if (granted.kind === 'OK' && auth.longLived !== undefined) {
    const long = keyRequest(auth.longLived.exchange, login.app, granted.accessToken)
    granted = readGrant(auth, await send(connector, deps, long, null))
  }
  if (granted.kind !== 'OK') return stopOf(granted)
  const signed = { token: granted.accessToken, refresh: granted.refreshToken }
  if (account.kind === 'none') return { ...signed, ref: null }
  const open = { ...signed, ref: null }
  return await step<Signed | Unsigned>(
    async () => {
      const who = await send(
        connector,
        deps,
        { method: 'GET', path: account.who.path, query: {}, body: undefined },
        signed.token,
      )
      const reported = account.who.answer.safeParse(who.body)
      if (isOk(who.status) && reported.success)
        return { ...signed, ref: AccountRef.parse(reported.data.ref) }
      // A provider may say its rate limit as a 403, which only the connector's own reading tells.
      const limited = !isOk(who.status) && connector.check.answer(who).kind === 'BUSY'
      return { code: limited ? 'BUSY' : 'NO_ACCOUNT', status: who.status, open }
    },
    (stop) => ({ ...stop, open }),
  )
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

/**
 * A new key from the login, then the connector's check with it. The key goes into `held` as soon
 * as it is issued, so the logout ends its session too.
 */
export async function renew(
  { connector, deps, signed }: Reading,
  held: string[],
  input: unknown,
): Promise<Stop | null | 'NONE'> {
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
    // A long key is not renewed here: Instagram refuses one younger than a day.
    if (auth.kind !== 'oauth2_code' || login.kind !== 'oauth' || signed.refresh === null)
      return 'NONE'
    const request = refreshRequest(auth, login.app, signed.refresh)
    const granted = readGrant(auth, await send(connector, deps, request, null))
    if (granted.kind !== 'OK') return stopOf(granted)
    token = granted.accessToken
  }
  held.push(token)
  const answered = await call(
    { connector, deps, signed: { ...signed, token } },
    check,
    input,
    'renewed',
  )
  return answered.kind === 'OK' ? null : stopOf(answered)
}

/** A logout of each session the proof opened with the system's own login. */
async function loggedOut(
  auth: Extract<Connector['auth'], { kind: 'client_credentials' }>,
  connector: Connector,
  deps: LiveDeps,
  held: readonly string[],
): Promise<Stop | null | 'NONE'> {
  const request = logoutRequest(auth)
  if (request === null) return 'NONE'
  let refused: Stop | null = null
  for (const token of new Set(held)) {
    const answer = await send(connector, deps, request, token)
    if (!loggedOutBy(auth, answer)) refused ??= { code: 'NOT_LOGGED_OUT', status: answer.status }
  }
  return refused
}

/** Ends every session the proof opened; a revoke of the newest key ends the whole grant. */
export async function disconnect(
  { connector, deps, signed }: Reading,
  held: readonly string[],
): Promise<Stop | null | 'NONE'> {
  const { auth } = connector
  if (auth.kind === 'client_credentials') return await loggedOut(auth, connector, deps, held)
  if (deps.login.kind !== 'oauth' || auth.revoke === undefined) return 'NONE'
  // A revoke path always names the account, so a login that failed before reading it cannot revoke:
  // the grant stays, and is said.
  if (signed.ref === null) return { code: 'NOT_REVOKED', status: null }
  const request = revokeRequest(auth, {
    accountRef: signed.ref,
    clientId: deps.login.app.clientId,
  })
  if (request === null) return 'NONE'
  const answer = await send(connector, deps, request, held.at(-1) ?? signed.token)
  return isOk(answer.status) ? null : { code: 'NOT_REVOKED', status: answer.status }
}
