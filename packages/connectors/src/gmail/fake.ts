import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  authorizePage,
  exchangeCode,
  nextKey,
  serveOnLoopback,
  tokenRoute,
} from '@conexus/connector-sdk/testing'
import { recordedMails, recording } from './recordings.ts'

const APP = { clientId: 'google-app-inventado', clientSecret: 'google-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'
const MESSAGES_PATH = '/gmail/v1/users/me/messages'
const LABELS_PATH = '/gmail/v1/users/me/labels'

type Switches = {
  /** The next logins leave the mail box unticked. */
  boxUnticked: boolean
  /** Every renewal answers `invalid_grant`, as after the person took the app's access away. */
  revoke: boolean
  /** The most ids a page brings, under what was asked, as Google's may; null: what was asked. */
  pageRows: number | null
}

/** A message of the mailbox, as Google sends it with `format=full`. */
type Mail = Readonly<{
  id: string
  threadId: string
  internalDate: string
  [field: string]: unknown
}>

export type GmailFake = OAuthFake &
  Readonly<{
    switches: Switches
    /** The access keys issued so far end (401); a renewal gives a good one. */
    expireAccess: () => void
    /** Puts the message in the mailbox, over the one with its `id`. */
    write: (mail: Mail) => void
  }>

type Grant = { mail: boolean }
type World = {
  app: typeof APP
  switches: Switches
  redirectUri: string
  codes: Map<string, Held<object>>
  access: Map<string, Grant>
  refresh: Map<string, Grant>
  count: { issued: number }
  mailbox: Map<string, Mail>
}

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

/** A new access key in the recorded token answer, with the renewal key only where Google sent one. */
function issued(world: World, name: 'troca' | 'renovacao', grant: Grant) {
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
        issue: () => issued(world, 'troca', { mail: !world.switches.boxUnticked }),
      }),
    // Google keeps the renewal key: its answer to a renewal carries no new one.
    renew: async (_world, form) => {
      const grant = world.refresh.get(form.get('refresh_token') ?? '')
      if (world.switches.revoke || grant === undefined) return recorded('recusa-renovacao')
      return issued(world, 'renovacao', grant)
    },
  })
}

/** The seconds a search word of Gmail's names (`after:1797000000`), or null. */
function secondsOf(q: string | null, word: 'after' | 'before'): number | null {
  const found = new RegExp(`${word}:(\\d+)`).exec(q ?? '')?.[1]
  return found === undefined ? null : Number(found)
}

/** One page of ids in the envelope Google sends; a page with no id keeps only the estimate. */
function listed(world: World, url: URL): Response {
  const q = url.searchParams.get('q')
  const after = secondsOf(q, 'after')
  const before = secondsOf(q, 'before')
  const matching = [...world.mailbox.values()].filter((mail) => {
    const at = Math.floor(Number(mail.internalDate) / 1000)
    return (after === null || at >= after) && (before === null || at < before)
  })
  const from = Number(url.searchParams.get('pageToken')?.replace('pagina-', '') ?? 0)
  const asked = Number(url.searchParams.get('maxResults') ?? 100)
  const end = from + Math.min(asked, world.switches.pageRows ?? asked)
  if (matching.length === 0) return Response.json(recording('mensagens-vazia').body)
  return Response.json({
    messages: matching.slice(from, end).map(({ id, threadId }) => ({ id, threadId })),
    ...(end < matching.length ? { nextPageToken: `pagina-${end}` } : {}),
    resultSizeEstimate: matching.length,
  })
}

function api(world: World, request: Request, url: URL): Response {
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  const grant = world.access.get(key)
  if (grant === undefined) return recorded('recusa-chave-errada')
  if (url.pathname === '/oauth2/v3/userinfo') return recorded('conta')
  if (url.pathname === '/gmail/v1/users/me/profile') return recorded('perfil')
  if (
    url.pathname !== MESSAGES_PATH &&
    url.pathname !== LABELS_PATH &&
    !url.pathname.startsWith(`${MESSAGES_PATH}/`)
  )
    return new Response(null, { status: 404 })
  if (!grant.mail) return recorded('recusa-sem-ler')
  if (url.pathname === LABELS_PATH) return recorded('rotulos')
  if (url.pathname === MESSAGES_PATH) return listed(world, url)
  const mail = world.mailbox.get(url.pathname.slice(MESSAGES_PATH.length + 1))
  return mail === undefined ? recorded('recusa-id-inexistente') : Response.json(mail)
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
 * A Gmail that answers with the recorded bodies, on one origin for its login page, its tokens and
 * its API. It takes the Hub's `redirectUri` as configuration and refuses any other.
 */
export function gmailFake({
  redirectUri = REDIRECT_URI,
}: Readonly<{ redirectUri?: string }> = {}): GmailFake {
  const switches: Switches = { boxUnticked: false, revoke: false, pageRows: null }
  const mailbox = new Map<string, Mail>(recordedMails().map((mail) => [mail.id, mail]))
  const world: World = {
    app: APP,
    switches,
    redirectUri,
    codes: new Map(),
    access: new Map(),
    refresh: new Map(),
    count: { issued: 0 },
    mailbox,
  }
  return {
    app: APP,
    redirectUri,
    handle: (request) => handle(world, request),
    serve: () => serveOnLoopback((request) => handle(world, request)),
    recordings: new URL('./recordings/', import.meta.url),
    switches,
    expireAccess: () => world.access.clear(),
    write: (mail) => void mailbox.set(mail.id, mail),
  }
}
