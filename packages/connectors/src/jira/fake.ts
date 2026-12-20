import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  authorizePage,
  exchangeCode,
  nextKey,
  serveOnLoopback,
  tokenRoute,
} from '@conexus/connector-sdk/testing'
import { recordedIssues, recordedProjects, recordedSite, recording } from './recordings.ts'

const APP = { clientId: 'jira-app-inventado', clientSecret: 'jira-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'
/** The page size Jira takes when none is asked (the OpenAPI's `default` of `maxResults`). */
const DEFAULT_ROWS = 50
const BOUNDED = /^updated >= (\d+) ORDER BY created ASC$/

type Switches = {
  /** The next logins open two sites, as an account-level grant may. */
  twoSites: boolean
  /** Every renewal answers `invalid_grant`, as after the person took the app's access away. */
  revoke: boolean
  /** The search answers its documented 400, as to a JQL Jira will not run. */
  refuseSearch: boolean
  /** The most issues a page brings, under what was asked, as Jira's may with many fields; null: what was asked. */
  pageRows: number | null
}

type Issue = ReturnType<typeof recordedIssues>[number]
type Kept = Readonly<{ issue: Issue; changedAt: number }>

export type JiraFake = OAuthFake &
  Readonly<{
    switches: Switches
    /** The access keys issued so far end (401); a renewal gives a good one. */
    expireAccess: () => void
    /** Writes the issue over the one with its `id`, or as a new one, changed at that instant. */
    write: (issue: Issue, changedAt: number) => void
    /** Deletes the issue with this `id`: the search no longer finds it. */
    remove: (id: string) => void
    /** Each JQL the search was asked, in order. */
    asked: readonly string[]
  }>

type World = {
  app: typeof APP
  switches: Switches
  redirectUri: string
  codes: Map<string, Held<object>>
  access: Set<string>
  refresh: Set<string>
  count: { issued: number }
  issues: Map<string, Kept>
  asked: string[]
}

/** Jira writes `+0000`; the double compares instants. */
export function instantOf(text: string): number {
  return Date.parse(text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
}

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

/** A new pair: renewal keys rotate, so each renewal sends a new one and the one used ends. */
function issued(world: World, name: 'troca' | 'renovacao'): Response {
  const access = nextKey(world, 'ak')
  const refresh = nextKey(world, 'rk')
  world.access.add(access)
  world.refresh.add(refresh)
  const { body } = recording(name)
  return Response.json({ ...Object(body), access_token: access, refresh_token: refresh })
}

function token(world: World, request: Request): Promise<Response> {
  return tokenRoute(world, request, () => recorded('recusa-app'), {
    exchange: (_world, form) =>
      exchangeCode(world, form, {
        invalid: () => recorded('recusa-codigo'),
        issue: () => issued(world, 'troca'),
      }),
    renew: async (_world, form) => {
      const used = form.get('refresh_token') ?? ''
      if (world.switches.revoke || !world.refresh.delete(used)) return recorded('recusa-renovacao')
      return issued(world, 'renovacao')
    },
  })
}

function sizeOf(url: URL): number {
  return Number(url.searchParams.get('maxResults') ?? DEFAULT_ROWS)
}

/** One page of the search: the bounded JQL, oldest first, paged by an opaque token. */
function searched(world: World, url: URL): Response {
  const jql = url.searchParams.get('jql') ?? ''
  world.asked.push(jql)
  const bounded = BOUNDED.exec(jql)
  if (bounded === null || world.switches.refuseSearch) return recorded('recusa-jql')
  const since = Number(bounded[1])
  const matching = [...world.issues.values()]
    .filter(({ changedAt }) => changedAt >= since)
    .map(({ issue }) => issue)
    .sort((a, b) => instantOf(String(a.fields.created)) - instantOf(String(b.fields.created)))
  const from = Number(url.searchParams.get('nextPageToken')?.replace('pagina-', '') ?? 0)
  const rows = Math.min(sizeOf(url), world.switches.pageRows ?? Number.MAX_SAFE_INTEGER)
  const end = from + rows
  const last = end >= matching.length
  return Response.json({
    ...Object(recording('tarefas-vazia').body),
    isLast: last,
    ...(last ? {} : { nextPageToken: `pagina-${end}` }),
    issues: matching.slice(from, end),
  })
}

/** One page of the projects, by position, in the envelope the documentation shows. */
function projects(url: URL): Response {
  const all = recordedProjects()
  const from = Number(url.searchParams.get('startAt') ?? 0)
  const end = from + sizeOf(url)
  return Response.json({
    ...Object(recording('projetos-2').body),
    startAt: from,
    maxResults: end - from,
    total: all.length,
    isLast: end >= all.length,
    values: all.slice(from, end),
  })
}

function api(world: World, request: Request, url: URL): Response {
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  if (!world.access.has(key)) return recorded('recusa-chave-errada')
  if (url.pathname === '/oauth/token/accessible-resources')
    return recorded(world.switches.twoSites ? 'sites-dois' : 'sites-um')
  const base = `/ex/jira/${recordedSite().id}/rest/api/3`
  if (url.pathname === `${base}/search/jql`) return searched(world, url)
  if (url.pathname === `${base}/project/search`) return projects(url)
  if (url.pathname === `${base}/field`) return recorded('campos')
  return new Response(null, { status: 404 })
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/authorize' && request.method === 'GET')
    return authorizePage(world, url, {
      prefix: 'cd',
      invalid: () => new Response(null, { status: 400 }),
      refuses: () => false,
      extra: () => ({}),
    })
  if (url.pathname === '/oauth/token' && request.method === 'POST') return token(world, request)
  return api(world, request, url)
}

/**
 * Atlassian on this machine, on one origin for its login page, its tokens and the gateway, with
 * the bodies of `recordings/`. It takes the Hub's `redirectUri` as configuration and refuses any other.
 */
export function jiraFake({
  redirectUri = REDIRECT_URI,
}: Readonly<{ redirectUri?: string }> = {}): JiraFake {
  const switches: Switches = {
    twoSites: false,
    revoke: false,
    refuseSearch: false,
    pageRows: null,
  }
  const issues = new Map<string, Kept>(
    recordedIssues().map((issue) => [
      issue.id,
      { issue, changedAt: instantOf(issue.fields.updated) },
    ]),
  )
  const world: World = {
    app: APP,
    switches,
    redirectUri,
    codes: new Map(),
    access: new Set(),
    refresh: new Set(),
    count: { issued: 0 },
    issues,
    asked: [],
  }
  return {
    app: APP,
    redirectUri,
    handle: (request) => handle(world, request),
    serve: () => serveOnLoopback((request) => handle(world, request)),
    switches,
    expireAccess: () => world.access.clear(),
    write: (issue, changedAt) => void issues.set(issue.id, { issue, changedAt }),
    remove: (id) => void issues.delete(id),
    asked: world.asked,
  }
}
