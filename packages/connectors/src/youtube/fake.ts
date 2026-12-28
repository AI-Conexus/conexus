import type { OAuthFake } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { googleDouble } from '../google-drive/fake-google.ts'
import { recording } from './recordings.ts'

type Switches = {
  /** Channels the person lost: out of every list, and 403 when their data is asked. */
  gone: Set<string>
  /** How many days and videos there are, the recorded ones repeated; null: the recorded ones. */
  rows: number | null
}

export type YouTubeFake = OAuthFake & Readonly<{ switches: Switches }>

const Channels = z.looseObject({
  items: z.array(
    z.looseObject({
      id: z.string(),
      contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }),
    }),
  ),
})

const Videos = z.looseObject({
  items: z.array(z.looseObject({ contentDetails: z.looseObject({ videoId: z.string() }) })),
})

const Report = z.looseObject({ rows: z.array(z.array(z.union([z.string(), z.number()]))) })

function recorded(name: Parameters<typeof recording>[0]): Response {
  const { body, status } = recording(name)
  return Response.json(body, { status })
}

/** `count` of the recorded ones, `again` giving a repeat its own key. */
function repeated<T>(all: readonly T[], count: number | null, again: (one: T, at: number) => T) {
  const cycles = Math.ceil((count ?? all.length) / all.length)
  return Array.from({ length: cycles }, () => all)
    .flat()
    .slice(0, count ?? all.length)
    .map((one, at) => (at < all.length ? one : again(one, at)))
}

function held(switches: Switches) {
  return Channels.parse(recording('canais').body).items.filter(({ id }) => !switches.gone.has(id))
}

/** A page of a list by cursor: the token is where the next one starts. */
function page(url: URL, items: readonly unknown[]): Response {
  const from = Number(url.searchParams.get('pageToken')?.replace('pagina-', '') ?? 0)
  const end = from + Number(url.searchParams.get('maxResults') ?? 5)
  return Response.json({
    items: items.slice(from, end),
    ...(end < items.length ? { nextPageToken: `pagina-${end}` } : {}),
  })
}

function channels(switches: Switches, url: URL): Response {
  const id = url.searchParams.get('id')
  if (id === null) return page(url, held(switches))
  return Response.json({ items: held(switches).filter((each) => each.id === id) })
}

function videos(switches: Switches, url: URL): Response {
  const list = url.searchParams.get('playlistId')
  const owner = held(switches).some(
    ({ contentDetails }) => contentDetails.relatedPlaylists.uploads === list,
  )
  if (!owner) return recorded('recusa-canal')
  const { items } = Videos.parse(recording('videos').body)
  const all = repeated(items, switches.rows, (one, at) => ({
    ...one,
    contentDetails: { ...one.contentDetails, videoId: `${one.contentDetails.videoId}-${at}` },
  }))
  return page(url, all)
}

/** The day `at` days after the first recorded one. */
function dayAfter(first: string, at: number): string {
  const day = new Date(`${first}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + at)
  return day.toISOString().slice(0, 10)
}

function reports(switches: Switches, url: URL): Response {
  const canal = url.searchParams.get('ids')?.replace('channel==', '')
  if (!held(switches).some(({ id }) => id === canal)) return recorded('recusa-canal')
  const { rows, ...rest } = Report.parse(recording('desempenho').body)
  const all = repeated(rows, switches.rows, ([, ...measures], at) => [
    dayAfter(String(rows[0]?.[0]), at),
    ...measures,
  ])
  const from = Number(url.searchParams.get('startIndex') ?? 1) - 1
  const asked = all.slice(from, from + Number(url.searchParams.get('maxResults')))
  return Response.json(asked.length === 0 ? rest : { ...rest, rows: asked })
}

function api(switches: Switches, url: URL): Response {
  if (url.pathname === '/oauth2/v3/userinfo') return recorded('conta')
  if (url.pathname === '/youtube/v3/channels') return channels(switches, url)
  if (url.pathname === '/youtube/v3/playlistItems') return videos(switches, url)
  if (url.pathname === '/v2/reports') return reports(switches, url)
  return new Response(null, { status: 404 })
}

function hostOf(path: string): string {
  if (path === '/token') return 'oauth2.googleapis.com'
  if (path === '/v2/reports') return 'youtubeanalytics.googleapis.com'
  return path.startsWith('/youtube/') ? 'youtube.googleapis.com' : 'www.googleapis.com'
}

/** YouTube on this machine: the login, the tokens and the reads, with the recorded bodies. */
export function youtubeFake({ redirectUri }: { redirectUri?: string } = {}): YouTubeFake {
  const switches: Switches = { gone: new Set(), rows: null }
  const double = googleDouble({
    redirectUri,
    recording,
    recordings: new URL('./recordings/', import.meta.url),
    hostOf,
    api: (_request, url) => api(switches, url),
  })
  return { ...double, switches }
}
