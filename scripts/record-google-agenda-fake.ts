// The stand-in for Google and the person that the recorder's tests drive: invented bytes in the
// documented shapes. It proves the recorder, and none of these bodies is a recording.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { googleAgenda } from '../packages/connectors/src/google-agenda/definition.ts'
import { agendaCopySession, agendaSession } from './record-google-agenda.ts'
import { AgendaRaw } from './record-google-agenda-wire.ts'

export const APP = { clientId: 'client-invented.apps.test', clientSecret: 'secret-invented-0001' }
const FOLDERS: string[] = []

export function removeRawFolders(): void {
  for (const folder of FOLDERS) rmSync(folder, { recursive: true, force: true })
}

type Rules = Readonly<{
  /** A renewal ends every access key issued before it. */
  renewalEndsKeys?: boolean
  /** The person leaves the calendar box unticked at the second login. */
  boxUnticked?: boolean
  /** The person clicks "I deleted it" once before deleting. */
  clicksEarly?: boolean
  /** The short session of the copy: one login, and the click is an event saved free and private. */
  copy?: boolean
}>

const MARKED = {
  id: 'realid4',
  status: 'confirmed',
  summary: 'consulta',
  transparency: 'transparent',
  visibility: 'private',
  updated: '2026-12-07T12:00:00.000Z',
}

const EVENTS = [
  {
    id: 'realid1',
    status: 'confirmed',
    summary: 'dentista',
    location: 'Rua Verdadeira 10',
    start: { dateTime: '2026-12-01T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    updated: '2026-12-01T12:00:00.000Z',
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU'],
  },
  {
    id: 'realid1_20261208T130000Z',
    recurringEventId: 'realid1',
    status: 'cancelled',
    originalStartTime: { dateTime: '2026-12-08T10:00:00-03:00' },
  },
  { id: 'realid2', status: 'confirmed', summary: 'Feriado', updated: '2026-12-02T09:00:00.000Z' },
]

type Held = { calendar: boolean; ended: boolean }
type World = {
  rules: Rules
  keys: Map<string, Held>
  issued: number
  logins: number
  deleted: boolean
}

function refusal(status: number, reason: string): Response {
  const message = `Refused for project 123456789012: ${reason}`
  return Response.json({ error: { code: status, message, errors: [{ reason }] } }, { status })
}

function oauthRefusal(error: string, status: number): Response {
  return Response.json({ error }, { status })
}

function key(world: World, calendar: boolean, refresh: boolean): Response {
  world.issued += 1
  const access = `access-invented-${world.issued}`
  world.keys.set(access, { calendar, ended: false })
  const scope = calendar
    ? 'openid https://www.googleapis.com/auth/calendar.events.readonly'
    : 'openid'
  return Response.json({
    access_token: access,
    expires_in: 3599,
    token_type: 'Bearer',
    scope,
    ...(refresh ? { refresh_token: 'refresh-invented-1' } : {}),
    id_token: 'header.payload.signature-invented',
  })
}

async function token(world: World, request: Request): Promise<Response> {
  const form = new URLSearchParams(await request.text())
  if (form.get('client_secret') !== APP.clientSecret) return oauthRefusal('invalid_client', 401)
  if (form.get('grant_type') === 'refresh_token') {
    if (form.get('refresh_token') !== 'refresh-invented-1')
      return oauthRefusal('invalid_grant', 400)
    if (world.rules.renewalEndsKeys) for (const held of world.keys.values()) held.ended = true
    return key(world, true, false)
  }
  if (!form.get('code')?.startsWith('code-invented')) return oauthRefusal('invalid_grant', 400)
  world.logins += 1
  const full = world.logins > 1 || world.rules.copy === true
  return key(world, full && !world.rules.boxUnticked, full)
}

function page(world: World, url: URL): Response {
  const since = url.searchParams.get('updatedMin')
  if (since !== null && Date.parse(since) < Date.parse('2026-11-15T00:00:00Z'))
    return refusal(410, 'updatedMinTooLongAgo')
  const clicked = world.rules.copy
    ? MARKED
    : { id: 'realid3', status: 'cancelled', updated: '2026-12-07T12:00:00.000Z' }
  const all = world.deleted ? [...EVENTS, clicked] : EVENTS
  const matching = all.filter(
    (e) =>
      since === null ||
      Date.parse(('updated' in e ? e.updated : undefined) ?? '') >= Date.parse(since),
  )
  const from = Number(url.searchParams.get('pageToken')?.slice('page-'.length) ?? 0)
  const size = Number(url.searchParams.get('maxResults') ?? 250)
  const next = from + size < matching.length ? { nextPageToken: `page-${from + size}` } : {}
  return Response.json({ items: matching.slice(from, from + size), ...next })
}

function events(world: World, request: Request, url: URL): Response {
  const held = world.keys.get(request.headers.get('authorization')?.slice('Bearer '.length) ?? '')
  if (held === undefined || held.ended) return refusal(401, 'authError')
  return held.calendar ? page(world, url) : refusal(403, 'insufficientPermissions')
}

function google(rules: Rules) {
  const world: World = { rules, keys: new Map(), issued: 0, logins: 0, deleted: false }
  const seen: Request[] = []
  const fake: typeof fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input)
    seen.push(request.clone())
    const url = new URL(request.url)
    if (url.origin === 'https://oauth2.googleapis.com') return token(world, request)
    if (url.pathname === '/oauth2/v3/userinfo')
      return Response.json({ sub: '998877665544332211009', email: 'pessoa@empresa-real.test' })
    return events(world, request, url)
  }
  return {
    fake,
    seen,
    delete() {
      world.deleted = true
    },
  }
}

/** The person: follows the one page, signs in at each "Open Google" and says when an event is deleted. */
export async function person(
  origin: string,
  world: Readonly<{ delete: () => void }>,
  stop: () => boolean,
  early: boolean,
) {
  let hurried = early
  const asked: URL[] = []
  while (!stop()) {
    const page = await fetch(origin).then(
      (r) => r.text(),
      () => '',
    )
    if (page.includes('href="/google"')) {
      const to = await fetch(`${origin}/google`, { redirect: 'manual' })
      const authorize = new URL(to.headers.get('location') ?? '')
      asked.push(authorize)
      const back = new URL(authorize.searchParams.get('redirect_uri') ?? '')
      back.searchParams.set('state', authorize.searchParams.get('state') ?? '')
      back.searchParams.set('code', `code-invented-${asked.length}`)
      await fetch(back, { redirect: 'manual' })
    } else if (page.includes('href="/done"')) {
      if (!hurried) world.delete()
      hurried = false
      await fetch(`${origin}/done`, { redirect: 'manual' })
    }
    await sleep(5)
  }
  return asked
}

async function driven<T>(
  rules: Rules,
  hold: (session: Parameters<typeof agendaSession>[0]) => Promise<T>,
) {
  const world = google(rules)
  const out = mkdtempSync(join(tmpdir(), 'agenda-raw-'))
  FOLDERS.push(out)
  const said: string[] = []
  const waited: number[] = []
  let over = false
  let browser: Promise<URL[]> = Promise.resolve([])
  const session = hold({
    fetch: world.fake,
    connector: googleAgenda,
    app: APP,
    out,
    port: 0,
    say: (line) => {
      said.push(line)
      const origin = /^Open (http:\S+)/.exec(line)?.[1]
      if (origin !== undefined)
        browser = person(origin, world, () => over, rules.clicksEarly === true)
    },
    wait: async (ms) => {
      waited.push(ms)
    },
    now: () => new Date('2026-12-07T12:00:00.000Z'),
  }).finally(() => {
    over = true
  })
  const held = await session
  const files = readdirSync(out)
  const text = files.map((name) => readFileSync(join(out, name), 'utf8')).join('\n')
  return { held, files, text, out, said, waited, world, asked: await browser }
}

export async function run(rules: Rules = {}) {
  const { held, ...done } = await driven(rules, agendaSession)
  return { ...done, findings: held }
}

export function runCopy() {
  return driven({ copy: true }, agendaCopySession)
}

export function rawsOf(out: string) {
  return readdirSync(out)
    .filter((name) => name.endsWith('.raw.json'))
    .sort()
    .map((name) => AgendaRaw.parse(JSON.parse(readFileSync(join(out, name), 'utf8'))))
}
