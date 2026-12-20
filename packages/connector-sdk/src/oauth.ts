import { z } from 'zod'
import type { CredentialClass } from './credential-class.ts'
import type { Native, ProviderAnswer, ProviderRequest, TokenRequest } from './operation.ts'
import { isOk, locateOf } from './operation.ts'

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

/** A login the person makes at the provider and comes back from with a code, exchanged for a token and renewed with a refresh token. */
export type OAuth2CodeAuth = Readonly<{
  kind: 'oauth2_code'
  credentialClass: CredentialClass
  app: AppSource
  authorize: Readonly<{
    url: `https://${string}` // the browser's page, never fetched
    // `NONE`: the provider documents no PKCE, so neither the page nor the exchange carries it (Nango's `disable_pkce`).
    pkce: 'S256' | 'NONE'
    params: Readonly<Record<string, string>> // fixed extras, `scope` among them
  }>
  // A form body, on the connector's origin unless the provider serves its tokens from another one.
  // `clientAuth`: where the app's keys go (RFC 6749 §2.3.1); `BODY`, the default, puts them in the
  // form, `BASIC` only in an `Authorization: Basic` header (Nango's `token_request_auth_method: basic`).
  token: Readonly<{
    path: `/${string}`
    origin?: `https://${string}`
    clientAuth?: 'BODY' | 'BASIC'
  }>
  // Absent: the provider has no call to take the grant back, and Desligar only forgets the keys.
  // Sent with the connection's own bearer; `{account}` and `{app}` in the path are the seller's account and the installation's app id.
  revoke?: Readonly<{ method: 'DELETE' | 'POST'; path: `/${string}` }>
  // refreshToken absent: the provider keeps the old one (RFC 6749 §6), and the Hub keeps it too
  answer: z.ZodType<
    Readonly<{ accessToken: string; refreshToken?: string; expiresInSeconds: number }>
  >
  refusals: Readonly<{ grant: readonly string[]; app: readonly string[] }> // the body's `error` (RFC 6749 §5.2)
}>

/** The one way to declare an OAuth login: it refuses an authorization page that is not https, a token origin that is not a bare https origin and an error listed as both the grant's and the app's. */
export function oauth2Code(auth: Omit<OAuth2CodeAuth, 'kind'>): OAuth2CodeAuth {
  if (!URL.canParse(auth.authorize.url) || new URL(auth.authorize.url).protocol !== 'https:')
    throw new Error('The authorization page must be https')
  const { origin } = auth.token
  if (
    origin !== undefined &&
    !(URL.canParse(origin) && new URL(origin).origin === origin && origin.startsWith('https://'))
  )
    throw new Error('The token origin must be a bare https origin')
  if (auth.revoke !== undefined && !/\{account\}/.test(auth.revoke.path))
    throw new Error('The revoke path must name the {account}')
  const both = auth.refusals.grant.filter((error) => auth.refusals.app.includes(error))
  if (both.length > 0)
    throw new Error(`Refusal listed as the grant's and the app's: ${both.join(', ')}`)
  return Object.freeze({
    ...auth,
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
  if (auth.authorize.pkce === 'NONE') return url
  url.searchParams.set('code_challenge', a.challenge)
  url.searchParams.set('code_challenge_method', auth.authorize.pkce)
  return url
}

/**
 * The `Authorization: Basic` value: `id:secret` in Base64, as the providers that take it write it
 * (Conta Azul's `changecode` page, AWS Cognito, Nango's `basic`), with no form-encoding first.
 */
export function basicOf(app: AppKeys): string {
  return `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}`
}

/** The grant's form, with the app's keys in it or, for `BASIC`, only in the header; never in the URL. */
function tokenRequestOf(
  auth: OAuth2CodeAuth,
  app: AppKeys,
  grant: Record<string, string>,
): TokenRequest {
  const basic = auth.token.clientAuth === 'BASIC'
  const keys = basic ? {} : { client_id: app.clientId, client_secret: app.clientSecret }
  const [type, ...rest] = Object.entries(grant)
  return {
    method: 'POST',
    path: auth.token.path,
    query: {},
    body: undefined,
    form: new URLSearchParams([
      ...(type === undefined ? [] : [type]),
      ...Object.entries(keys),
      ...rest,
    ]),
    headers: {
      accept: 'application/json',
      ...(basic ? { authorization: basicOf(app) } : {}),
    },
  }
}

/** The exchange of the code, everything in the form body (or the app's keys in the header) and nothing in the URL; the executor alone sends it (S36). */
export function codeRequest(
  auth: OAuth2CodeAuth,
  app: AppKeys,
  a: Readonly<{ code: string; redirectUri: string; verifier: string }>,
): TokenRequest {
  return tokenRequestOf(auth, app, {
    grant_type: 'authorization_code',
    code: a.code,
    redirect_uri: a.redirectUri,
    ...(auth.authorize.pkce === 'NONE' ? {} : { code_verifier: a.verifier }),
  })
}

/** The renewal, in the same form body. */
export function refreshRequest(
  auth: OAuth2CodeAuth,
  app: AppKeys,
  refreshToken: string,
): TokenRequest {
  return tokenRequestOf(auth, app, { grant_type: 'refresh_token', refresh_token: refreshToken })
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
