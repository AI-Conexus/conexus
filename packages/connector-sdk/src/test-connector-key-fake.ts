// The double of the invented system whose key renews itself: a short key from the code, a long one from the exchange, the next from the renewal.
import type { OAuthFake } from './conformance-session.ts'
import { serveOnLoopback } from './loopback.ts'
import type { Flow } from './oauth-double.ts'
import { consentPage, exchangeCode, nextKey } from './oauth-double.ts'

export const KEY_LIFE_SECONDS = 60 * 24 * 60 * 60

export type CofreFake = OAuthFake &
  Readonly<{
    /** What a test flips on the two key calls: answer them, answer 503, or refuse the key. */
    switches: { exchange: 'pass' | 'refused'; renew: 'pass' | 'down' | 'refused' | 'object-error' }
    /** The keys that read, newest last, and how many renewals were asked. */
    keys(): Readonly<{ short: readonly string[]; long: readonly string[]; renewals: number }>
  }>

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export function cofreFake(a: Readonly<{ redirectUri: string }>): CofreFake {
  const flow: Flow<object> = {
    app: { clientId: 'cofre-app', clientSecret: 'cofre-secret-invented' },
    redirectUri: a.redirectUri,
    codes: new Map(),
    count: { issued: 0 },
  }
  const short: string[] = []
  const long: string[] = []
  let renewals = 0
  const switches: CofreFake['switches'] = { exchange: 'pass', renew: 'pass' }

  function grant(keys: string[], prefix: string, expiresIn: number) {
    const key = nextKey(flow, prefix)
    keys.push(key)
    return answer({ access_token: key, expires_in: expiresIn })
  }
  function refused() {
    return answer({ error: 'invalid_grant' }, 400)
  }
  function keyCall(url: URL, taken: readonly string[]): Response {
    if (!taken.includes(url.searchParams.get('access_token') ?? '')) return refused()
    return grant(long, 'longa', KEY_LIFE_SECONDS)
  }
  function exchanged(url: URL): Response {
    if (url.searchParams.get('client_secret') !== flow.app.clientSecret)
      return answer({ error: 'invalid_client' }, 401)
    return switches.exchange === 'pass' ? keyCall(url, short) : refused()
  }
  function renewed(url: URL): Response {
    renewals += 1
    if (switches.renew === 'down') return answer({}, 503)
    // Meta's shape: `error` is an object, which the login's lists of strings do not name.
    if (switches.renew === 'object-error') return answer({ error: { code: 190 } }, 400)
    return switches.renew === 'pass' ? keyCall(url, long) : refused()
  }
  async function token(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    return exchangeCode(flow, form, { invalid: refused, issue: () => grant(short, 'curta', 3600) })
  }
  function read(path: string, request: Request): Response {
    const bearer = (request.headers.get('authorization') ?? '').replace('Bearer ', '')
    if (!long.includes(bearer))
      return answer({ code: 'NO_KEY', message: 'Recusado.', details: 'Pelo dublê.' }, 401)
    if (path === '/eu') return answer({ id: 'conta-1', name: 'Cofre da Ana' })
    if (path === '/itens') return answer({ items: ['um', 'dois'] })
    return answer({ code: 'NOT_FOUND', message: 'Não há.', details: '' }, 404)
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/autorizar') return consentPage(flow, url)
    if (url.pathname === '/token') return token(request)
    if (url.pathname === '/trocar') return exchanged(url)
    if (url.pathname === '/renovar') return renewed(url)
    return read(url.pathname, request)
  }

  return {
    app: flow.app,
    redirectUri: flow.redirectUri,
    switches,
    keys: () => ({ short: [...short], long: [...long], renewals }),
    handle,
    serve: () => serveOnLoopback(handle),
    recordings: { unrecorded: 'an invented system' },
  }
}
