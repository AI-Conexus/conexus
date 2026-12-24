import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  authorizePage,
  exchangeCode,
  nextKey,
  serveOnLoopback,
  tokenRoute,
} from '@conexus/connector-sdk/testing'
import { recordedEvents, recording } from './recordings.ts'

const APP = { clientId: 'google-app-inventado', clientSecret: 'google-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'
const EVENTS_PATH = '/calendar/v3/calendars/primary/events'
/** How far back `updatedMin` may go before Google answers 410 (about 29 days, Airbyte's measure). */
const KEPT_MS = 29 * 24 * 60 * 60 * 1000

type Switches = {
  /** The next logins leave the calendar box unticked. */
  boxUnticked: boolean
  /** Every renewal answers `invalid_grant`, as after the person took the app's access away. */
  revoke: boolean
  /** The most rows a page brings, under what was asked, as Google's may; null: what was asked. */
  pageRows: number | null
}

/** An event of the calendar and when it last changed, which a cancelled one may not say itself. */
type Kept = Readonly<{
  event: Readonly<{ id: string; [field: string]: unknown }>
  changedAt: number
}>

export type GoogleAgendaFake = OAuthFake &
  Readonly<{
    switches: Switches
    /** The access keys issued so far end (401); a renewal gives a good one. */
    expireAccess: () => void
    /** Writes the event over the one with its `id`, or as a new one, changed at that instant. */
    write: (event: Kept['event'], changedAt: number) => void
  }>

type Grant = { calendar: boolean }
type World = {
  app: typeof APP
  switches: Switches
  redirectUri: string
  codes: Map<string, Held<object>>
  access: Map<string, Grant>
  refresh: Map<string, Grant>
  count: { issued: number }
  calendar: Map<string, Kept>
  /** The double's own clock, which says how old an `updatedMin` is. */
  now: () => number
}

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

/** A new access key in the recorded token answer, with the renewal key only where Google sent one. */
function issued(world: World, name: 'troca' | 'troca-sem-agenda' | 'renovacao', grant: Grant) {
  const { body } = recording(name)
  const access = nextKey(world, 'ak')
  world.access.set(access, grant)
  const answer = { ...body, access_token: access }
  if (!('refresh_token' in body)) return Response.json(answer)
  const refresh = nextKey(world, 'rk')
  world.refresh.set(refresh, grant)
  return Response.json({ ...answer, refresh_token: refresh })
}

function token(world: World, request: Request): Promise<Response> {
  return tokenRoute(world, request, () => recorded('recusa-segredo'), {
    exchange: (_world, form) =>
      exchangeCode(world, form, {
        invalid: () => recorded('recusa-codigo'),
        issue: () =>
          world.switches.boxUnticked
            ? issued(world, 'troca-sem-agenda', { calendar: false })
            : issued(world, 'troca', { calendar: true }),
      }),
    // Google keeps the renewal key: its answer to a renewal carries no new one.
    renew: async (_world, form) => {
      const grant = world.refresh.get(form.get('refresh_token') ?? '')
      if (world.switches.revoke || grant === undefined) return recorded('recusa-renovacao')
      return issued(world, 'renovacao', grant)
    },
  })
}

/** One page of the recorded calendar, in the envelope Google sends, which a page with no event keeps. */
function listed(world: World, url: URL): Response {
  const since = url.searchParams.get('updatedMin')
  if (since !== null && Date.parse(since) < world.now() - KEPT_MS)
    return recorded('recusa-instante-antigo')
  const matching = [...world.calendar.values()]
    .filter(({ changedAt }) => since === null || changedAt >= Date.parse(since))
    .map(({ event }) => event)
  const from = Number(url.searchParams.get('pageToken')?.replace('pagina-', '') ?? 0)
  const asked = Number(url.searchParams.get('maxResults') ?? 250)
  const end = from + Math.min(asked, world.switches.pageRows ?? asked)
  return Response.json({
    ...recording('eventos-vazia').body,
    ...(end < matching.length ? { nextPageToken: `pagina-${end}` } : {}),
    items: matching.slice(from, end),
  })
}

function api(world: World, request: Request, url: URL): Response {
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  const grant = world.access.get(key)
  if (grant === undefined) return recorded('recusa-chave-errada')
  if (url.pathname === '/oauth2/v3/userinfo') return recorded('conta')
  if (url.pathname !== EVENTS_PATH) return new Response(null, { status: 404 })
  return grant.calendar ? listed(world, url) : recorded('recusa-sem-escopo')
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/o/oauth2/v2/auth' && request.method === 'GET')
    return authorizePage(world, url, {
      prefix: 'cd',
      invalid: () => new Response(null, { status: 400 }),
      refuses: () => false,
      extra: () => ({}),
    })
  if (url.pathname === '/token' && request.method === 'POST') return token(world, request)
  return api(world, request, url)
}

/**
 * A Google that answers with the recorded bodies, on one origin for its login page, its tokens and
 * its API. It takes the Hub's `redirectUri` as configuration and refuses any other.
 */
export function googleAgendaFake({
  redirectUri = REDIRECT_URI,
  now,
}: Readonly<{ redirectUri?: string; now?: () => number }> = {}): GoogleAgendaFake {
  const switches: Switches = { boxUnticked: false, revoke: false, pageRows: null }
  const calendar = new Map<string, Kept>(
    recordedEvents().map((event) => [event.id, { event, changedAt: Date.parse(event.updated) }]),
  )
  const world: World = {
    app: APP,
    switches,
    redirectUri,
    codes: new Map(),
    access: new Map(),
    refresh: new Map(),
    count: { issued: 0 },
    calendar,
    // Left alone, the calendar is as old as its last change, whenever the test runs.
    now: now ?? (() => Math.max(...[...calendar.values()].map(({ changedAt }) => changedAt))),
  }
  return {
    app: APP,
    redirectUri,
    handle: (request) => handle(world, request),
    serve: () => serveOnLoopback((request) => handle(world, request)),
    recordings: new URL('./recordings/', import.meta.url),
    switches,
    expireAccess: () => world.access.clear(),
    write: (event, changedAt) => void calendar.set(event.id, { event, changedAt }),
  }
}
