import type { OAuthFake } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { googleDouble } from '../google-drive/fake-google.ts'
import { AccountSummaries } from './operations/propriedades.ts'
import { recording } from './recordings.ts'

type Switches = {
  /** Properties the person lost access to: out of the list, and 403 when asked. */
  gone: Set<string>
  /** How many rows each report has, the recorded ones repeated; null: the recorded ones. */
  rows: number | null
}

export type GoogleAnalyticsFake = OAuthFake & Readonly<{ switches: Switches }>

const Asked = z.object({
  dimensions: z.array(z.object({ name: z.string() })),
  offset: z.coerce.number(),
  limit: z.coerce.number(),
})

const Summaries = z.object({
  accountSummaries: z.array(
    z.looseObject({
      propertySummaries: z.array(z.looseObject({ property: z.string() })).default([]),
    }),
  ),
})

const Report = z.looseObject({
  rows: z.array(
    z.object({
      dimensionValues: z.array(z.object({ value: z.string() })),
      metricValues: z.array(z.object({ value: z.string() })),
    }),
  ),
})

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

function accounts(switches: Switches) {
  return Summaries.parse(recording('contas').body).accountSummaries.map((account) => ({
    ...account,
    propertySummaries: account.propertySummaries.filter(
      ({ property }) => !switches.gone.has(property),
    ),
  }))
}

/** One page of accounts; the token is where the next one starts. */
function listed(switches: Switches, url: URL): Response {
  const all = accounts(switches)
  const from = Number(url.searchParams.get('pageToken')?.replace('pagina-', '') ?? 0)
  const end = from + Number(url.searchParams.get('pageSize') ?? 50)
  return Response.json({
    accountSummaries: all.slice(from, end),
    ...(end < all.length ? { nextPageToken: `pagina-${end}` } : {}),
  })
}

/** The recorded rows of a report, `count` of them: a repeat gets its own last dimension. */
async function reported(switches: Switches, request: Request): Promise<Response> {
  const { dimensions, offset, limit } = Asked.parse(await request.json())
  const names = dimensions.map(({ name }) => name)
  const name = names.includes('pagePath')
    ? 'paginas'
    : names.includes('sessionDefaultChannelGroup')
      ? 'canais'
      : 'visao-geral'
  const { rows, ...rest } = Report.parse(recording(name).body)
  const count = switches.rows ?? rows.length
  const page = Array.from({ length: count }, (_, at) => {
    const row = rows[at % rows.length]
    if (row === undefined || at < rows.length) return row
    const values = row.dimensionValues.map((each, position) =>
      position === row.dimensionValues.length - 1 && position > 0
        ? { value: `${each.value}-${at}` }
        : each,
    )
    return { ...row, dimensionValues: values }
  }).slice(offset, offset + limit)
  return Response.json({ ...rest, rows: page, rowCount: count })
}

function property(switches: Switches, name: string): Response {
  const found = accounts(switches)
    .flatMap(({ propertySummaries }) => propertySummaries)
    .find((each) => each.property === name)
  if (found === undefined) return recorded('recusa-propriedade')
  return Response.json({ name, displayName: found.displayName })
}

async function api(switches: Switches, request: Request, url: URL): Promise<Response> {
  if (url.pathname === '/oauth2/v3/userinfo') return recorded('conta')
  if (url.pathname === '/v1beta/accountSummaries') return listed(switches, url)
  const [, name = '', run] = /^\/v1beta\/(properties\/\d+)(:runReport)?$/.exec(url.pathname) ?? []
  if (run === undefined) return property(switches, name)
  const known = AccountSummaries.parse({ accountSummaries: accounts(switches) })
  const held = known.accountSummaries
    .flatMap(({ propertySummaries }) => propertySummaries)
    .some((each) => `properties/${each.property}` === name)
  return held ? reported(switches, request) : recorded('recusa-propriedade')
}

function hostOf(path: string): string {
  if (path === '/token') return 'oauth2.googleapis.com'
  if (path === '/oauth2/v3/userinfo') return 'www.googleapis.com'
  return path.endsWith(':runReport')
    ? 'analyticsdata.googleapis.com'
    : 'analyticsadmin.googleapis.com'
}

/** Google Analytics on this machine: the login, the tokens and the reads, with the recorded bodies. */
export function googleAnalyticsFake({
  redirectUri,
}: {
  redirectUri?: string
} = {}): GoogleAnalyticsFake {
  const switches: Switches = { gone: new Set(), rows: null }
  const double = googleDouble({
    redirectUri,
    recording,
    recordings: new URL('./recordings/', import.meta.url),
    hostOf,
    api: (request, url) => api(switches, request, url),
  })
  return { ...double, switches }
}
