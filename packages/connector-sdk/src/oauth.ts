import { z } from 'zod'
import type { CredentialClass } from './credential-class.ts'
import type { Native, ProviderAnswer, ProviderRequest, TokenRequest } from './operation.ts'
import { isOk, locateOf } from './operation.ts'
import type { LocalizedText } from './text.ts'

/** The token answer of RFC 6749 §5.1: the key, the renewal key when one comes, and the seconds the key lasts. */
export const rfc6749Answer = z
  .object({
    access_token: z.string().min(1).max(8192),
    refresh_token: z.string().min(1).max(8192).optional(),
    expires_in: z.number().int().positive(),
  })
  .transform(({ access_token, refresh_token, expires_in }) => ({
    accessToken: access_token,
    ...(refresh_token === undefined ? {} : { refreshToken: refresh_token }),
    expiresInSeconds: expires_in,
  }))

/** The installation's app: the Hub reads it from a file (S31) and hands it in; the kit never keeps it (S36). */
export type AppKeys = Readonly<{ clientId: string; clientSecret: string }>

/** Whose app the connection authorizes (W1): the installation's now; `{ from: 'connection'; fields }` later. */
export type AppSource = Readonly<{ from: 'installation' }>

/**
 * A `GET` on the connector's API origin that trades or renews the access key. A query value of
 * `{app}`, `{secret}` or `{key}` is the installation's app id, its secret or the access key.
 */
export type KeyCall = Readonly<{ path: `/${string}`; query: Readonly<Record<string, string>> }>

/** The age at which a long key is renewed on its next use: Instagram renews no key younger than this. */
export const KEY_RENEW_AFTER_MS = 24 * 60 * 60 * 1000

/** A login the person makes at the provider and comes back from with a code, exchanged for a token and renewed with a refresh token or, `longLived`, with the access key itself. */
export type OAuth2CodeAuth = Readonly<{
  kind: 'oauth2_code'
  credentialClass: CredentialClass
  app: AppSource
  authorize: Readonly<{
    url: `https://${string}` // the browser's page, never fetched
    pkce: 'S256'
    params: Readonly<Record<string, string>> // fixed extras, `scope` among them
  }>
  // A form body, on the connector's origin unless the provider serves its tokens from another one.
  token: Readonly<{ path: `/${string}`; origin?: `https://${string}` }>
  // Absent: the provider has no call to take the grant back, and Desligar only forgets the keys.
  // Sent with the connection's own bearer; `{account}` and `{app}` in the path are the seller's account and the installation's app id.
  revoke?: Readonly<{ method: 'DELETE' | 'POST'; path: `/${string}` }>
  // refreshToken absent: the provider keeps the old one (RFC 6749 §6), and the Hub keeps it too
  answer: z.ZodType<
    Readonly<{ accessToken: string; refreshToken?: string; expiresInSeconds: number }>
  >
  refusals: Readonly<{ grant: readonly string[]; app: readonly string[] }> // the body's `error` (RFC 6749 §5.2)
  /**
   * For a provider that gives no refresh token: the code's key is short, `exchange` trades it for a
   * long one right after the sign-in, and `renew` trades a long one for the next before it ends.
   * Both answers are read by `answer`.
   */
  longLived?: Readonly<{ exchange: KeyCall; renew: KeyCall }>
  /**
   * The login ends on the system's own file picker and reaches only what was picked there: choosing
   * more is a new login. `choose` names that act, `none` says nothing was chosen; the screens add
   * that what is picked reaches whoever reads the company's data.
   */
  filePick?: Readonly<{ choose: LocalizedText; none: LocalizedText }>
}>

/** The key renews itself, so handing it to the copy task (0077) would hand out the renewal. */
function assertLongKey({ longLived, credentialClass }: Omit<OAuth2CodeAuth, 'kind'>): void {
  if (longLived === undefined) return
  if (credentialClass === 'SHAREABLE') throw new Error('A long-lived key is not shareable')
  for (const { query } of [longLived.exchange, longLived.renew])
    if (!Object.values(query).includes('{key}')) throw new Error('A key call must send the {key}')
}

/** The one way to declare an OAuth login: it refuses an authorization page that is not https, a token origin that is not a bare https origin, an error listed as both the grant's and the app's, a key call without `{key}` and a long key that could be copied. */
export function oauth2Code(auth: Omit<OAuth2CodeAuth, 'kind'>): OAuth2CodeAuth {
  if (!URL.canParse(auth.authorize.url) || new URL(auth.authorize.url).protocol !== 'https:')
    throw new Error('The authorization page must be https')
  const { origin } = auth.token
  if (
    origin !== undefined &&
    !(URL.canParse(origin) && new URL(origin).origin === origin && origin.startsWith('https://'))
  )
    throw new Error('The token origin must be a bare https origin')
  const said = Object.values(auth.filePick ?? {})
  if (said.some((text) => text['pt-BR'] === '' || text.en === ''))
    throw new Error('The file pick words must be written in both languages')
  if (auth.revoke !== undefined && !/\{account\}/.test(auth.revoke.path))
    throw new Error('The revoke path must name the {account}')
  const both = auth.refusals.grant.filter((error) => auth.refusals.app.includes(error))
  if (both.length > 0)
    throw new Error(`Refusal listed as the grant's and the app's: ${both.join(', ')}`)
  assertLongKey(auth)
  return Object.freeze({
    ...auth,
    longLived: auth.longLived === undefined ? undefined : Object.freeze({ ...auth.longLived }),
    kind: 'oauth2_code',
    token: Object.freeze({ ...auth.token }),
    revoke: auth.revoke === undefined ? undefined : Object.freeze({ ...auth.revoke }),
    authorize: Object.freeze({
      ...auth.authorize,
      params: Object.freeze({ ...auth.authorize.params }),
    }),
    refusals: Object.freeze({
      grant: Object.freeze([...auth.refusals.grant]),
      app: Object.freeze([...auth.refusals.app]),
    }),
  })
}

/**
 * The page the person is sent to: the fixed params, then ours. The client secret is not an input, so
 * it cannot be in it. `origin` is a double's: the authorization path placed on it.
 */
export function authorizeUrl(
  auth: OAuth2CodeAuth,
  a: Readonly<{ clientId: string; redirectUri: string; state: string; challenge: string }>,
  origin?: string,
): URL {
  const given = new URL(auth.authorize.url)
  const url = origin === undefined ? given : new URL(given.pathname, origin)
  for (const [name, value] of Object.entries(auth.authorize.params))
    url.searchParams.set(name, value)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', a.clientId)
  url.searchParams.set('redirect_uri', a.redirectUri)
  url.searchParams.set('state', a.state)
  url.searchParams.set('code_challenge', a.challenge)
  url.searchParams.set('code_challenge_method', auth.authorize.pkce)
  return url
}

function tokenRequestOf(auth: OAuth2CodeAuth, form: Record<string, string>): TokenRequest {
  return {
    method: 'POST',
    path: auth.token.path,
    query: {},
    body: undefined,
    form: new URLSearchParams(form),
    headers: { accept: 'application/json' },
  }
}

/** The exchange of the code, everything in the form body and nothing in the URL; the executor alone sends it (S36). */
export function codeRequest(
  auth: OAuth2CodeAuth,
  app: AppKeys,
  a: Readonly<{ code: string; redirectUri: string; verifier: string }>,
): TokenRequest {
  return tokenRequestOf(auth, {
    grant_type: 'authorization_code',
    client_id: app.clientId,
    client_secret: app.clientSecret,
    code: a.code,
    redirect_uri: a.redirectUri,
    code_verifier: a.verifier,
  })
}

/** The renewal, in the same form body. */
export function refreshRequest(
  auth: OAuth2CodeAuth,
  app: AppKeys,
  refreshToken: string,
): TokenRequest {
  return tokenRequestOf(auth, {
    grant_type: 'refresh_token',
    client_id: app.clientId,
    client_secret: app.clientSecret,
    refresh_token: refreshToken,
  })
}

/** A key call with its placeholders filled; the executor alone sends it (S36). */
export function keyRequest(call: KeyCall, app: AppKeys, accessToken: string): ProviderRequest {
  const filled: Record<string, string> = {
    '{app}': app.clientId,
    '{secret}': app.clientSecret,
    '{key}': accessToken,
  }
  const query = Object.fromEntries(
    Object.entries(call.query).map(([name, value]) => [name, filled[value] ?? value]),
  )
  return { method: 'GET', path: call.path, query, body: undefined }
}

/** The call that takes the grant back, for the seller's account and the installation's app; the executor adds the bearer. Null: the connector declares none. */
export function revokeRequest(
  auth: OAuth2CodeAuth,
  a: Readonly<{ accountRef: string; clientId: string }>,
): ProviderRequest | null {
  if (auth.revoke === undefined) return null
  const path = `/${auth.revoke.path
    .slice(1)
    .replace('{account}', encodeURIComponent(a.accountRef))
    .replace('{app}', encodeURIComponent(a.clientId))}` as const
  return { method: auth.revoke.method, path, query: {}, body: undefined }
}

/** What the exchange or the renewal answered: tokens, the person's grant refused, the app refused, or a body the kit cannot read. */
export type GrantAnswered =
  | Readonly<{
      kind: 'OK'
      accessToken: string
      refreshToken: string | null
      expiresInSeconds: number
    }>
  | Readonly<{ kind: 'GRANT_REFUSED' | 'APP_REFUSED' | 'UNREADABLE'; native: Native }>

function errorOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null
  return typeof body.error === 'string' ? body.error : null
}

/** A 2xx in the schema is `OK`; a 2xx outside it carries no body (it may hold a token); a refusal is read by the body's `error`, as the connector lists it (RFC 6749 §5.2). */
export function readGrant(auth: OAuth2CodeAuth, answer: ProviderAnswer): GrantAnswered {
  if (isOk(answer.status)) {
    const token = auth.answer.safeParse(answer.body)
    if (token.success)
      return {
        kind: 'OK',
        accessToken: token.data.accessToken,
        refreshToken: token.data.refreshToken ?? null,
        expiresInSeconds: token.data.expiresInSeconds,
      }
    return {
      kind: 'UNREADABLE',
      native: { status: answer.status, ...locateOf(answer.body), body: null },
    }
  }
  const error = errorOf(answer.body)
  const located = locateOf(answer.body)
  const native = {
    status: answer.status,
    code: located.code ?? error,
    message: located.message,
    body: answer.body,
  }
  if (error !== null && auth.refusals.grant.includes(error))
    return { kind: 'GRANT_REFUSED', native }
  if (error !== null && auth.refusals.app.includes(error)) return { kind: 'APP_REFUSED', native }
  return { kind: 'UNREADABLE', native }
}
