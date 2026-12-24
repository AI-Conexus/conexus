import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  authorizePage,
  exchangeCode,
  nextKey,
  serveOnLoopback,
  tokenRoute,
} from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { recording } from './recordings.ts'

const APP = { clientId: 'app-inventado', clientSecret: 'segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'
const Rows = z.array(z.record(z.string(), z.unknown()))

function recorded(name: Parameters<typeof recording>[0], changed: object = {}): Response {
  const { body, status } = recording(name)
  return Response.json({ ...body, ...changed }, { status })
}

function worldOf(redirectUri: string) {
  return {
    app: APP,
    redirectUri,
    codes: new Map<string, Held<object>>(),
    count: { issued: 0 },
    access: new Set<string>(),
    refresh: new Set<string>(),
  }
}
type World = ReturnType<typeof worldOf>

/** A new pair of keys in the recorded token answer. */
function issue(world: World): Response {
  const access = nextKey(world, 'ak')
  const refresh = nextKey(world, 'rk')
  world.access.add(access)
  world.refresh.add(refresh)
  return recorded('troca', { access_token: access, refresh_token: refresh })
}

function token(world: World, request: Request): Promise<Response> {
  return tokenRoute(world, request, () => recorded('recusa-app'), {
    exchange: (_world, form) =>
      exchangeCode(world, form, {
        invalid: () => recorded('recusa-codigo'),
        issue: () => issue(world),
      }),
    // A renewal key works once.
    renew: async (_world, form) =>
      world.refresh.delete(form.get('refresh_token') ?? '')
        ? issue(world)
        : recorded('recusa-codigo'),
  })
}

/** One page of the recorded rows. */
function page(url: URL): Response {
  const rows = Rows.parse(recording('registros').body.items)
  const from = Number(url.searchParams.get('cursor') ?? 0)
  const end = from + Number(url.searchParams.get('limit') ?? 100)
  const next = end < rows.length ? { next: String(end) } : {}
  return recorded('registros', { items: rows.slice(from, end), ...next })
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/authorize')
    return authorizePage(world, url, {
      prefix: 'cd',
      invalid: () => new Response(null, { status: 400 }),
      refuses: () => false,
      extra: () => ({}),
    })
  if (url.pathname === '/token') return token(world, request)
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  if (!world.access.has(key)) return recorded('recusa-chave-errada')
  if (url.pathname === '/me') return recorded('conta')
  return url.pathname === '/registros' ? page(url) : new Response(null, { status: 404 })
}

// docs.meu-sistema.invalid: the routes, and whether a renewal key works once, as the real one does.
/** Meu Sistema on this machine: its login page, its tokens and its reads, with the recorded bodies. */
export function meuSistemaFake({ redirectUri = REDIRECT_URI } = {}): OAuthFake {
  const world = worldOf(redirectUri)
  return {
    app: APP,
    redirectUri,
    handle: (request) => handle(world, request),
    serve: () => serveOnLoopback((request) => handle(world, request)),
    recordings: new URL('./recordings/', import.meta.url),
  }
}
