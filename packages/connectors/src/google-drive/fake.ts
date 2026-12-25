import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  consentPage,
  nextKey,
  recordedToken,
  serveOnLoopback,
} from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { recording } from './recordings.ts'

const APP = { clientId: 'google-app-inventado', clientSecret: 'google-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'

type Switches = {
  /** Spreadsheets the person took back: out of the list, and 404 when asked. */
  gone: Set<string>
  /** The project's Drive and Sheets APIs are off: every read answers 403. */
  apiOff: boolean
  /** The most files a page of the list brings, under what was asked; null: what was asked. */
  pageFiles: number | null
  /** Header cells the person retitled, by their recorded text; '' clears one. */
  retitled: Map<string, string>
}

export type GoogleDriveFake = OAuthFake & Readonly<{ switches: Switches }>

const Files = z.object({ files: z.array(z.looseObject({ id: z.string() })) })

const Grid = z.object({
  sheets: z.tuple([
    z.looseObject({
      properties: z.looseObject({ gridProperties: z.object({ rowCount: z.number() }) }),
      data: z.tuple([
        z.object({ rowData: z.array(z.object({ values: z.array(z.unknown()).optional() })) }),
      ]),
    }),
  ]),
})

const Asked = z.object({ dataFilters: z.array(z.object({ a1Range: z.string() })) })

type Recorded = Parameters<typeof recording>[0]

/** Which recorded answers a spreadsheet has: its tabs, and each tab's grid by the tab's name. */
type Book = Readonly<{ tabs: Recorded; grids: Readonly<Record<string, Recorded>> }>

const BOOKS: ReadonlyMap<string, Book> = new Map<string, Book>([
  [
    '1PrecosInventados_planilha-000000000000001',
    { tabs: 'abas-precos', grids: { Tabela: 'grade-precos' } },
  ],
  [
    '1ClientesInventados_planilha-00000000000002',
    {
      tabs: 'abas-clientes',
      grids: { Clientes: 'grade-clientes', "Antigos d'ontem": 'grade-antigos' },
    },
  ],
])

/** Nothing changed: the double answers as the recordings say. */
function switchedOff(): Switches {
  return { gone: new Set(), apiOff: false, pageFiles: null, retitled: new Map() }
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

/** The host each route the Hub calls lives on. */
function hostOf(path: string): string {
  if (path === '/token') return 'oauth2.googleapis.com'
  return path.startsWith('/v4/') ? 'sheets.googleapis.com' : 'www.googleapis.com'
}

/** A `fields` mask of a request, `a,b.c(d,e)`: what Google leaves in its answer. */
type Mask = { [name: string]: Mask }

function maskOf(fields: string): Mask {
  const root: Mask = {}
  const open = [root]
  let at = root
  for (const [token] of fields.matchAll(/\w+|[(),]/g)) {
    if (token === '(') open.push(at)
    else if (token === ')') open.pop()
    else if (token === ',') at = open.at(-1) ?? root
    else {
      const under = at[token] ?? {}
      at[token] = under
      at = under
    }
  }
  return root
}

function only(value: unknown, mask: Mask): unknown {
  if (Object.keys(mask).length === 0 || typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map((each) => only(each, mask))
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, held]) => {
      const under = mask[name]
      return under === undefined ? [] : [[name, only(held, under)]]
    }),
  )
}

/** An answer as Google sends it: the fields the request asked, and no other. */
function answered(url: URL, body: unknown): Response {
  const fields = url.searchParams.get('fields')
  return Response.json(fields === null ? body : only(body, maskOf(fields)))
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

/** One page of the recorded list of files. */
function listed({ switches }: World, url: URL): Response {
  const files = Files.parse(recording('planilhas').body).files.filter(
    ({ id }) => !switches.gone.has(id),
  )
  const from = Number(url.searchParams.get('pageToken')?.replace('pagina-', '') ?? 0)
  const asked = Number(url.searchParams.get('pageSize') ?? 100)
  const end = from + Math.min(asked, switches.pageFiles ?? asked)
  return answered(url, {
    ...(end < files.length ? { nextPageToken: `pagina-${end}` } : {}),
    files: files.slice(from, end),
  })
}

/** The rows of one `'Tab'!a:b` range that the grid holds, without the empty ones at its end. */
function cells(grid: z.infer<typeof Grid>, from: number, to: number) {
  const [sheet] = grid.sheets
  const end = Math.min(to, sheet.properties.gridProperties.rowCount)
  if (from > end) return null
  const rows = sheet.data[0].rowData.slice(from - 1, end)
  while (rows.length > 0 && rows.at(-1)?.values === undefined) rows.pop()
  return {
    ...(from === 1 ? {} : { startRow: from - 1 }),
    rowData: rows,
    rowMetadata: Array.from({ length: end - from + 1 }, () => ({ pixelSize: 21 })),
  }
}

const HeaderCell = z.looseObject({ formattedValue: z.string().optional() })

/** The header row as the person retitled it; every other row as recorded. */
function headed(
  row: z.infer<typeof Grid>['sheets'][number]['data'][number]['rowData'][number],
  retitled: Switches['retitled'],
) {
  return {
    values: (row.values ?? []).map((cell) => {
      const held = HeaderCell.parse(cell)
      const said = retitled.get(held.formattedValue ?? '')
      return said === undefined ? held : { ...held, formattedValue: said }
    }),
  }
}

async function ranged(world: World, grids: Book['grids'], request: Request, url: URL) {
  const ranges = Asked.parse(await request.json()).dataFilters.map(({ a1Range }) => {
    const [, quoted = '', from, to] = /^'(.*)'!(\d+):(\d+)$/.exec(a1Range) ?? []
    return { tab: quoted.replaceAll("''", "'"), from: Number(from), to: Number(to) }
  })
  const name = Object.entries(grids).find(([tab]) => tab === ranges[0]?.tab)?.[1]
  if (name === undefined) return new Response(null, { status: 400 })
  const grid = Grid.parse(recording(name).body)
  const [sheet] = grid.sheets
  const data = ranges.flatMap(({ from, to }) => {
    const found = cells(grid, from, to)
    if (found === null || from !== 1) return found ?? []
    const [header, ...rows] = found.rowData
    if (header === undefined) return found
    return { ...found, rowData: [headed(header, world.switches.retitled), ...rows] }
  })
  return answered(url, { sheets: [{ properties: sheet.properties, data }] })
}

async function api(world: World, request: Request, url: URL): Promise<Response> {
  if (world.switches.apiOff) return recorded('recusa-api-desligada')
  if (url.pathname === '/drive/v3/about')
    // Drive answers `about` to no request that names no field.
    return url.searchParams.has('fields')
      ? answered(url, recording('conta').body)
      : new Response(null, { status: 400 })
  if (url.pathname === '/drive/v3/files') return listed(world, url)
  const [, id = '', action] =
    /^\/v4\/spreadsheets\/([^/:]+)(:getByDataFilter)?$/.exec(url.pathname) ?? []
  const book = BOOKS.get(id)
  if (book === undefined || world.switches.gone.has(id)) return recorded('recusa-arquivo')
  return action === undefined
    ? answered(url, recording(book.tabs).body)
    : ranged(world, book.grids, request, url)
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  // The login page is the person's browser, which a test may send to any origin.
  if (url.pathname === '/o/oauth2/v2/auth') return consentPage(world, url)
  // On this machine every route comes to one origin, 127.0.0.1.
  if (url.hostname !== '127.0.0.1' && url.hostname !== hostOf(url.pathname))
    return new Response(null, { status: 400 })
  if (url.pathname === '/token') return token(world, request)
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  return world.access.has(key) ? api(world, request, url) : recorded('recusa-chave-errada')
}

/** Google Drive and Sheets on this machine: the login, the tokens and the reads, with the recorded bodies. */
export function googleDriveFake({ redirectUri = REDIRECT_URI } = {}): GoogleDriveFake {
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
