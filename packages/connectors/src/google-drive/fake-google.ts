// What the double of every Google connector shares: the login page, the tokens and the refusal of a
// wrong key, with the connector's own recorded bodies. It sits in the Drive's folder as `fake-*.ts`,
// where a double may load the kit's testing entry.
import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  consentPage,
  nextKey,
  recordedToken,
  serveOnLoopback,
} from '@conexus/connector-sdk/testing'

const APP = { clientId: 'google-app-inventado', clientSecret: 'google-segredo-inventado' }

/** The recordings every Google double has. */
type GoogleCase = 'troca' | 'renovacao' | 'recusa-app' | 'recusa-codigo' | 'recusa-chave-errada'

type GoogleDouble = Readonly<{
  redirectUri: string | undefined
  recording: (name: GoogleCase) => Readonly<{ status: number; body: object }>
  recordings: URL
  /** The host each route the Hub calls lives on. */
  hostOf: (path: string) => string
  /** A read of the API, asked with a key the login gave. */
  api: (request: Request, url: URL) => Response | Promise<Response>
}>

export function googleDouble(o: GoogleDouble): OAuthFake {
  const world = {
    app: APP,
    redirectUri: o.redirectUri ?? 'https://hub.exemplo.test/integrations/return',
    codes: new Map<string, Held<object>>(),
    count: { issued: 0 },
    access: new Set<string>(),
    refresh: new Set<string>(),
  }

  function recorded(name: GoogleCase): Response {
    const { body, status } = o.recording(name)
    return Response.json(body, { status })
  }

  /** A new access key in the recorded token answer, with the renewal key only where Google sends one. */
  function issued(name: 'troca' | 'renovacao'): Response {
    const { body } = o.recording(name)
    const access = nextKey(world, 'ak')
    world.access.add(access)
    if (!('refresh_token' in body)) return Response.json({ ...body, access_token: access })
    const refresh = nextKey(world, 'rk')
    world.refresh.add(refresh)
    return Response.json({ ...body, access_token: access, refresh_token: refresh })
  }

  function token(request: Request): Promise<Response> {
    return recordedToken(world, request, {
      appRefused: () => recorded('recusa-app'),
      codeRefused: () => recorded('recusa-codigo'),
      exchanged: () => issued('troca'),
      // Google keeps the renewal key: its answer to a renewal carries no new one.
      renewed: (key) => (world.refresh.has(key) ? issued('renovacao') : recorded('recusa-codigo')),
    })
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    // The login page is the person's browser, which a test may send to any origin.
    if (url.pathname === '/o/oauth2/v2/auth') return consentPage(world, url)
    // On this machine every route comes to one origin, 127.0.0.1.
    if (url.hostname !== '127.0.0.1' && url.hostname !== o.hostOf(url.pathname))
      return new Response(null, { status: 400 })
    if (url.pathname === '/token') return token(request)
    const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
    return world.access.has(key) ? o.api(request, url) : recorded('recusa-chave-errada')
  }

  return {
    app: APP,
    redirectUri: world.redirectUri,
    handle,
    serve: () => serveOnLoopback(handle),
    recordings: o.recordings,
  }
}
