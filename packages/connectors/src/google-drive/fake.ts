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

const APP = { clientId: 'google-app-inventado', clientSecret: 'google-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'

type Switches = {
  /** Spreadsheets the person took back: out of the list, and 404 when asked. */
  gone: Set<string>
  /** The project's Drive and Sheets APIs are off: every read answers 403. */
  apiOff: boolean
  /** The most files a page of the list brings, under what was asked; null: what was asked. */
  pageFiles: number | null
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
  return { gone: new Set(), apiOff: false, pageFiles: null }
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
  return tokenRoute(world, request, () => recorded('recusa-app'), {
    exchange: (_world, form) =>
      exchangeCode(world, form, {
        invalid: () => recorded('recusa-codigo'),
        issue: () => issued(world, 'troca'),
      }),
    // Google keeps the renewal key: its answer to a renewal carries no new one.
    renew: async (_world, form) =>
      world.refresh.has(form.get('refresh_token') ?? '')
        ? issued(world, 'renovacao')
        : recorded('recusa-codigo'),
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
  return Response.json({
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

async function ranged(grids: Book['grids'], request: Request) {
  const ranges = Asked.parse(await request.json()).dataFilters.map(({ a1Range }) => {
    const [, quoted = '', from, to] = /^'(.*)'!(\d+):(\d+)$/.exec(a1Range) ?? []
    return { tab: quoted.replaceAll("''", "'"), from: Number(from), to: Number(to) }
  })
  const name = Object.entries(grids).find(([tab]) => tab === ranges[0]?.tab)?.[1]
  if (name === undefined) return new Response(null, { status: 400 })
  const grid = Grid.parse(recording(name).body)
  const [sheet] = grid.sheets
  const data = ranges.flatMap(({ from, to }) => cells(grid, from, to) ?? [])
  return Response.json({ sheets: [{ properties: sheet.properties, data }] })
}

async function api(world: World, request: Request, url: URL): Promise<Response> {
  if (world.switches.apiOff) return recorded('recusa-api-desligada')
  if (url.pathname === '/drive/v3/about') return recorded('conta')
  if (url.pathname === '/drive/v3/files') return listed(world, url)
  const [, id = '', action] =
    /^\/v4\/spreadsheets\/([^/:]+)(:getByDataFilter)?$/.exec(url.pathname) ?? []
  const book = BOOKS.get(id)
  if (book === undefined || world.switches.gone.has(id)) return recorded('recusa-arquivo')
  return action === undefined ? recorded(book.tabs) : ranged(book.grids, request)
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/o/oauth2/v2/auth')
    return authorizePage(world, url, {
      prefix: 'cd',
      invalid: () => new Response(null, { status: 400 }),
      refuses: () => false,
      extra: () => ({}),
    })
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
