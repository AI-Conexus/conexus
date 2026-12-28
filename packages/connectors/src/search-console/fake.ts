import type { OAuthFake } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { googleDouble } from '../google-drive/fake-google.ts'
import { SiteList } from './operations/sites.ts'
import { recording } from './recordings.ts'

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

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

function held(switches: Switches) {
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

async function queried(switches: Switches, request: Request): Promise<Response> {
  const { dimensions, rowLimit, startRow } = Asked.parse(await request.json())
  const rows = rowsOf(dimensions, switches.rows).slice(startRow, startRow + rowLimit)
  const { rows: _recorded, ...rest } = Report.parse(recording('desempenho').body)
  return Response.json(rows.length === 0 ? rest : { ...rest, rows })
}

async function api(switches: Switches, request: Request, path: string): Promise<Response> {
  if (path === '/oauth2/v3/userinfo') return recorded('conta')
  if (path === '/webmasters/v3/sites') return Response.json({ siteEntry: held(switches) })
  const [, encoded = '', query] =
    /^\/webmasters\/v3\/sites\/([^/]+)(\/searchAnalytics\/query)?$/.exec(path) ?? []
  const site = held(switches).find(({ siteUrl }) => siteUrl === decodeURIComponent(encoded))
  if (site === undefined) return recorded('recusa-site')
  return query === undefined ? Response.json(site) : queried(switches, request)
}

/** Google Search Console on this machine: the login, the tokens and the reads, with the recorded bodies. */
export function searchConsoleFake({
  redirectUri,
}: {
  redirectUri?: string
} = {}): SearchConsoleFake {
  const switches: Switches = { gone: new Set(), rows: null }
  const double = googleDouble({
    redirectUri,
    recording,
    recordings: new URL('./recordings/', import.meta.url),
    hostOf: (path) => (path === '/token' ? 'oauth2.googleapis.com' : 'www.googleapis.com'),
    api: (request, url) => api(switches, request, url.pathname),
  })
  return { ...double, switches }
}
