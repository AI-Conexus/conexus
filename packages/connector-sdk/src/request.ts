import type { Connector } from './definition.ts'
import { continuationOf } from './link.ts'
import type { ProviderRequest, TokenRequest } from './operation.ts'

/** A path is one absolute path on the origin: one leading '/', no scheme, no userinfo, no '..', no backslash, even percent-encoded. */
function assertPath(path: string): void {
  const decoded = safeDecode(path)
  const refused =
    !path.startsWith('/') ||
    path.startsWith('//') ||
    [path, decoded].some((text) => text.includes('..') || text.includes('@') || text.includes('\\'))
  if (refused) throw new Error('Request path refused')
}

function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    throw new Error('Request path refused')
  }
}

/** Where a request goes when no double stands in: an OAuth exchange or renewal to the token's origin when the login declares one, the rest to the connector's. */
function ownOrigin(
  connector: Connector,
  request: ProviderRequest | TokenRequest,
  bearer: string | null,
): string {
  const { auth } = connector
  if (!('form' in request) || auth.kind !== 'oauth2_code' || auth.token.origin === undefined)
    return connector.origin
  if (bearer !== null) throw new Error('A bearer never goes to the token origin')
  return auth.token.origin
}

/**
 * The fetch Request of a connector: the one place a connector's URL is built (S36). `double` is a
 * local double's origin that the Hub's configuration names (U3), and it stands for every origin of
 * the connector; the URL is checked against the origin chosen.
 */
export function toRequest(
  connector: Connector,
  request: ProviderRequest | TokenRequest,
  bearer: string | null,
  double?: string,
): Request {
  assertPath(request.path)
  const origin = double ?? ownOrigin(connector, request, bearer)
  const url = new URL(request.path, origin)
  if (url.origin !== new URL(origin).origin) throw new Error('Request left its origin')
  const next = request.continuation === undefined ? undefined : continuationOf(origin, request)
  if (next === null) throw new Error('Request continuation refused')
  if (next === undefined)
    for (const [name, value] of Object.entries(request.query)) url.searchParams.set(name, value)
  const headers = new Headers('headers' in request ? request.headers : {})
  if (bearer !== null) headers.set('authorization', `Bearer ${bearer}`)
  let body: string | undefined
  if ('form' in request) {
    body = request.form.toString()
    headers.set('content-type', 'application/x-www-form-urlencoded')
  } else if (request.body !== undefined) {
    body = JSON.stringify(request.body)
    headers.set('content-type', 'application/json')
  }
  return new Request(next ?? url, { method: request.method, headers, body, redirect: 'error' })
}
