import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  consentPage,
  nextKey,
  recordedToken,
  serveOnLoopback,
} from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { SiteList } from './operations/sites.ts'
import { recording } from './recordings.ts'

const APP = { clientId: 'google-app-inventado', clientSecret: 'google-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'

type Switches = {
  /** Sites the person lost access to: out of the list, and 403 when asked. */
  gone: Set<string>
  /** How many rows each report has, the recorded ones repeated; null: the recorded ones. */
  rows: number | null
}

export type SearchConsoleFake = OAuthFake & Readonly<{ switches: Switches }>

const Asked = z.object({
  dimensions: z.array(z.string()),
  rowLimit: z.number(),
  startRow: z.number(),
})

const Report = z.looseObject({ rows: z.array(z.looseObject({ keys: z.array(z.string()) })) })

/** Nothing changed: the double answers as the recordings say. */
function switchedOff(): Switches {
  return { gone: new Set(), rows: null }
}

function worldOf(redirectUri: string) {
  return {
    app: APP,
    redirectUri,
    switches: switchedOff(),
    codes: new Map<string, Held<object>>(),
    count: { issued: 0 },
    access: new Set<string>(),
    refresh: new Set<string>(),
  }
}
type World = ReturnType<typeof worldOf>

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

/** A new access key in the recorded token answer, with the renewal key only where Google sends one. */
function issued(world: World, name: 'troca' | 'renovacao'): Response {
  const { body } = recording(name)
  const access = nextKey(world, 'ak')
  world.access.add(access)
  if (!('refresh_token' in body)) return Response.json({ ...body, access_token: access })
  const refresh = nextKey(world, 'rk')
  world.refresh.add(refresh)
  return Response.json({ ...body, access_token: access, refresh_token: refresh })
}

function token(world: World, request: Request): Promise<Response> {
  return recordedToken(world, request, {
    appRefused: () => recorded('recusa-app'),
    codeRefused: () => recorded('recusa-codigo'),
    exchanged: () => issued(world, 'troca'),
    // Google keeps the renewal key: its answer to a renewal carries no new one.
    renewed: (key) =>
      world.refresh.has(key) ? issued(world, 'renovacao') : recorded('recusa-codigo'),
  })
}

function held({ switches }: World) {
  return SiteList.parse(recording('sites').body).siteEntry.filter(
    ({ siteUrl }) => !switches.gone.has(siteUrl),
  )
}

/** The recorded rows of a report, `count` of them: a repeat gets its own last key. */
function rowsOf(dimensions: readonly string[], count: number | null) {
  const name = dimensions.includes('query')
    ? 'consultas'
    : dimensions.includes('page')
      ? 'paginas'
      : 'desempenho'
  const { rows } = Report.parse(recording(name).body)
  return Array.from({ length: count ?? rows.length }, (_, at) => {
    const row = rows[at % rows.length]
    if (row === undefined || at < rows.length) return row
    const last = `${row.keys.at(-1)}-${at}`
    return { ...row, keys: [...row.keys.slice(0, -1), last] }
  })
}

async function queried(world: World, request: Request): Promise<Response> {
  const { dimensions, rowLimit, startRow } = Asked.parse(await request.json())
  const rows = rowsOf(dimensions, world.switches.rows).slice(startRow, startRow + rowLimit)
  const { rows: _recorded, ...rest } = Report.parse(recording('desempenho').body)
  return Response.json(rows.length === 0 ? rest : { ...rest, rows })
}

async function api(world: World, request: Request, path: string): Promise<Response> {
  if (path === '/oauth2/v3/userinfo') return recorded('conta')
  if (path === '/webmasters/v3/sites') return Response.json({ siteEntry: held(world) })
  const [, encoded = '', query] =
    /^\/webmasters\/v3\/sites\/([^/]+)(\/searchAnalytics\/query)?$/.exec(path) ?? []
  const site = held(world).find(({ siteUrl }) => siteUrl === decodeURIComponent(encoded))
  if (site === undefined) return recorded('recusa-site')
  return query === undefined ? Response.json(site) : queried(world, request)
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  // The login page is the person's browser, which a test may send to any origin.
  if (url.pathname === '/o/oauth2/v2/auth') return consentPage(world, url)
  const host = url.pathname === '/token' ? 'oauth2.googleapis.com' : 'www.googleapis.com'
  // On this machine every route comes to one origin, 127.0.0.1.
  if (url.hostname !== '127.0.0.1' && url.hostname !== host)
    return new Response(null, { status: 400 })
  if (url.pathname === '/token') return token(world, request)
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  return world.access.has(key) ? api(world, request, url.pathname) : recorded('recusa-chave-errada')
}

/** Google Search Console on this machine: the login, the tokens and the reads, with the recorded bodies. */
export function searchConsoleFake({ redirectUri = REDIRECT_URI } = {}): SearchConsoleFake {
  const world = worldOf(redirectUri)
  return {
    app: APP,
    redirectUri,
    switches: world.switches,
    handle: (request) => handle(world, request),
    serve: () => serveOnLoopback((request) => handle(world, request)),
    recordings: new URL('./recordings/', import.meta.url),
  }
}
