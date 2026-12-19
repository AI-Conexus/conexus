import type { ProviderRequest, ResponseHeaders } from './operation.ts'

/** Cookies are the session's, never an operation's to read. */
const WITHHELD = new Set(['set-cookie', 'set-cookie2'])

/**
 * The response's headers as a read-only record: names in lower case, repeated ones joined as `Headers`
 * joins them, `set-cookie` left out, and `scrub` (the executor's replacement of the credential's
 * values) applied to each value, as it is to the body.
 */
export function responseHeaders(
  headers: Headers,
  scrub: (text: string) => string,
): ResponseHeaders | undefined {
  const kept = [...headers].filter(([name]) => !WITHHELD.has(name))
  return kept.length === 0
    ? undefined
    : Object.freeze(Object.fromEntries(kept.map(([name, value]) => [name, scrub(value)])))
}

const LINK_VALUE = /<([^>]*)>([^<]*)/g
const REL = /;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,]+))/i

/** The target of the `rel="next"` link of an RFC 8288 `Link` header value (GitHub's page links), or undefined when it names none. */
export function nextLinkOf(header: string | undefined): string | undefined {
  if (header === undefined) return undefined
  for (const [, target, params] of header.matchAll(LINK_VALUE)) {
    const rel = REL.exec(params ?? '')
    const names = (rel?.[1] ?? rel?.[2] ?? '').toLowerCase().split(/\s+/)
    if (target !== undefined && names.includes('next')) return target
  }
  return undefined
}

/** The request of a LINK read: the first page's own, or, when `link` is given, the next page's full URL, which replaces the query. */
export function continued(request: ProviderRequest, link: string | undefined): ProviderRequest {
  return link === undefined ? request : { ...request, continuation: link }
}

/** Whether the path is the base or sits under it, by whole segments. */
function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base.endsWith('/') ? base : `${base}/`)
}

/**
 * The URL a continuation names, when it may be sent: on the origin the request goes to (the scheme,
 * the host and the port), at the route of the request itself or, when the paging declares a base,
 * under it by whole path segments, with no userinfo and no fragment. The query and everything else
 * stay as the provider wrote them. Null when it must not.
 */
export function continuationOf(origin: string, request: ProviderRequest): URL | null {
  const { continuation, path, continuationBase } = request
  if (continuation === undefined || !URL.canParse(continuation) || !URL.canParse(path, origin))
    return null
  const url = new URL(continuation)
  const route = new URL(path, origin)
  const left =
    url.origin !== route.origin ||
    !(continuationBase === undefined
      ? url.pathname === route.pathname
      : under(url.pathname, continuationBase))
  return left || url.username !== '' || url.password !== '' || url.hash !== '' ? null : url
}
