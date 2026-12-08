// Each call of the Google session (`record-google-agenda.ts`), built by the connector's declaration
// and `toRequest`, as the Hub builds it, and kept as it arrived (testing T29).
import { createHash, randomBytes } from 'node:crypto'
import type { OAuth2CodeAuth, ProviderRequest } from '@conexus/connectors'
import {
  authorizeUrl,
  codeRequest,
  refreshRequest,
  requestOf,
  toRequest,
} from '@conexus/connectors'
import { z } from 'zod'
import type { Door } from './record-google-agenda-door.ts'
import type { Kept, Session } from './record-google-agenda-wire.ts'
import { MINUTE_MS, redactedTokens, sent } from './record-google-agenda-wire.ts'

const WRONG = 'wrong-value-0000'

const Tokens = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number(),
  scope: z.string().default(''),
})

const Events = z.looseObject({
  items: z.array(
    z.looseObject({
      id: z.string(),
      status: z.string().optional(),
      updated: z.string().optional(),
    }),
  ),
  nextPageToken: z.string().optional(),
})
type Event = z.infer<typeof Events>['items'][number]

export type Granted = Readonly<{
  access: string
  refresh: string | null
  expiresInSeconds: number
  scope: string
}>

export type World = Readonly<{
  s: Session
  auth: OAuth2CodeAuth
  kept: Kept
  door: Door
}>

/** One request to the token address, its answer kept with the keys redacted. */
export async function granted(
  w: World,
  name: string,
  request: ReturnType<typeof codeRequest>,
): Promise<Readonly<{ status: number; tokens: Granted | null }>> {
  const answer = await sent(w.s, toRequest(w.s.connector, request, null))
  const parsed = Tokens.safeParse(answer.body)
  const tokens =
    answer.status === 200 && parsed.success
      ? {
          access: parsed.data.access_token,
          refresh: parsed.data.refresh_token ?? null,
          expiresInSeconds: parsed.data.expires_in,
          scope: parsed.data.scope,
        }
      : null
  if (tokens !== null) {
    w.kept.hide(tokens.access)
    if (tokens.refresh !== null) w.kept.hide(tokens.refresh)
  }
  if (answer.status === 200 && tokens === null)
    throw new Error(`${name}: a 200 the script cannot read; nothing is saved.`)
  // The form carries the keys and is never kept: only the route.
  const route: ProviderRequest = {
    method: 'POST',
    path: request.path,
    query: {},
    body: undefined,
  }
  w.kept.save(name, route, { status: answer.status, body: redactedTokens(answer.body) })
  return { status: answer.status, tokens }
}

/** One trip through Google's login page, up to the exchange of the code. */
export async function login(
  w: World,
  name: string,
  scope: string | null,
  ask: string,
): Promise<Granted> {
  const { auth, door, s } = w
  const verifier = randomBytes(32).toString('base64url')
  const state = randomBytes(16).toString('base64url')
  const asked =
    scope === null
      ? auth
      : {
          ...auth,
          authorize: { ...auth.authorize, params: { ...auth.authorize.params, scope } },
        }
  const url = authorizeUrl(asked, {
    clientId: s.app.clientId,
    redirectUri: door.redirectUri,
    state,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  const came = door.login(url, state)
  door.tell(`${ask} <p><a href="/google">Open Google</a></p>`)
  s.say(`\n>> In the browser (${door.origin}): ${ask}`)
  const answer = await came
  if ('error' in answer) throw new Error(`Google sent back "${answer.error}". Run it again.`)
  w.kept.hide(answer.code)
  const exchange = codeRequest(auth, s.app, {
    code: answer.code,
    redirectUri: door.redirectUri,
    verifier,
  })
  const got = await granted(w, name, exchange)
  if (got.tokens === null) throw new Error(`The exchange answered ${got.status}.`)
  door.tell('Login received. Wait for the next step.')
  return got.tokens
}

/** One read of `eventos` as the connector declares it, with that key. */
export async function read(w: World, input: unknown, access: string) {
  const operation = w.s.connector.operations.find((one) => one.id === 'eventos')
  if (operation === undefined) throw new Error('The connector declares no eventos.')
  const request = requestOf(operation, input, { ref: null }, w.s.now())
  const answer = await sent(w.s, toRequest(w.s.connector, request, access))
  const events = Events.safeParse(answer.body)
  return {
    request,
    answer,
    events: answer.status === 200 && events.success ? events.data : null,
  }
}

export async function recordedRead(w: World, name: string, input: unknown, access: string) {
  const got = await read(w, input, access)
  w.kept.save(name, got.request, got.answer)
  return got
}

/** Whose account it is: the connector's `who`, read by its own schema. Without it nothing else is worth doing. */
export async function who(w: World, access: string): Promise<void> {
  const { account } = w.s.connector
  if (account.kind !== 'reported') throw new Error('The connector reports no account.')
  const request: ProviderRequest = {
    method: 'GET',
    path: account.who.path,
    query: {},
    body: undefined,
  }
  const answer = await sent(w.s, toRequest(w.s.connector, request, access))
  w.kept.save('conta', request, answer)
  if (answer.status !== 200 || !account.who.answer.safeParse(answer.body).success)
    throw new Error(
      `STOP: ${account.who.path} answered ${answer.status} in a shape the connector cannot read.`,
    )
}

const FIRST_PAGE_ROWS = 2
const MOST_PAGES = 20

/** The whole list in small pages; the second page asks with another size, to learn whether a cursor allows it. */
export async function wholeList(
  w: World,
  access: string,
  findings: { maxResultsMayChangeBetweenPages: boolean | null },
): Promise<Event[]> {
  const rows: Event[] = []
  let pageToken: string | undefined
  for (let page = 1; page <= MOST_PAGES; page += 1) {
    const maxResults = page === 2 ? FIRST_PAGE_ROWS + 1 : FIRST_PAGE_ROWS
    let got = await recordedRead(w, `eventos-completa-${page}`, { maxResults, pageToken }, access)
    if (page === 2) findings.maxResultsMayChangeBetweenPages = got.events !== null
    if (page === 2 && got.events === null)
      got = await recordedRead(
        w,
        'eventos-completa-2',
        { maxResults: FIRST_PAGE_ROWS, pageToken },
        access,
      )
    if (got.events === null) throw new Error(`The list answered ${got.answer.status}.`)
    rows.push(...got.events.items)
    pageToken = got.events.nextPageToken
    if (pageToken === undefined) return rows
  }
  throw new Error(`The calendar has more than ${MOST_PAGES} small pages; use a test calendar.`)
}

/** Asks from exactly the newest `updated`: inclusive when that event comes back. */
export async function inclusive(w: World, access: string, rows: Event[]): Promise<boolean | null> {
  const newest = rows
    .flatMap((row) => (row.updated === undefined ? [] : [{ id: row.id, at: row.updated }]))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  if (newest === undefined) return null
  const got = await recordedRead(
    w,
    'eventos-alterados-no-instante',
    { updatedMin: newest.at },
    access,
  )
  return got.events === null ? null : got.events.items.some((row) => row.id === newest.id)
}

const DELETE_TRIES = 3

/** The person deletes an event, and the read since just before shows what a deleted one carries. */
export async function deletedEvent(w: World, access: string): Promise<string[]> {
  const since = new Date(w.s.now().getTime() - MINUTE_MS).toISOString()
  let ask = 'Delete ONE event in Google Calendar, then click'
  for (let attempt = 1; attempt <= DELETE_TRIES; attempt += 1) {
    const click = w.door.click()
    w.door.tell(`${ask} <a href="/done">I deleted it</a>.`)
    w.s.say(`\n>> In the browser (${w.door.origin}): ${ask} "I deleted it".`)
    await click
    const got = await read(w, { updatedMin: since }, access)
    const gone = got.events?.items.find((row) => row.status === 'cancelled')
    // A read before the deletion is its own recording (the page with nothing changed), never overwritten.
    const name = gone === undefined ? 'eventos-sem-mudanca' : 'eventos-apagado'
    w.kept.save(name, got.request, got.answer)
    if (gone !== undefined) return Object.keys(gone).sort()
    ask = 'No deleted event came yet. Delete one, then click'
  }
  return []
}

/**
 * The two answers the copy needs, in one login (#1844): an event the person marks as free and
 * private, then a read since just after it, which brings no event.
 */
export async function markedThenNothing(w: World, access: string): Promise<void> {
  const since = new Date(w.s.now().getTime() - MINUTE_MS).toISOString()
  let ask =
    'Create ONE event with an invented title, set it to "Free" and "Private", save it, then click'
  for (let attempt = 1; attempt <= DELETE_TRIES; attempt += 1) {
    const click = w.door.click()
    w.door.tell(`${ask} <a href="/done">I saved it</a>.`)
    w.s.say(`\n>> In the browser (${w.door.origin}): ${ask} "I saved it".`)
    await click
    const got = await read(w, { updatedMin: since }, access)
    const marked = got.events?.items.find(
      (row) => row.transparency === 'transparent' && row.visibility === 'private',
    )
    if (marked?.updated === undefined) {
      ask = 'No free and private event came yet. Check both settings and save, then click'
      continue
    }
    w.kept.save('eventos-livre-particular', got.request, got.answer)
    const after = new Date(Date.parse(marked.updated) + 1).toISOString()
    const nothing = await read(w, { updatedMin: after }, access)
    const rows = z
      .looseObject({ items: z.array(z.unknown()).default([]) })
      .parse(nothing.answer.body)
    if (nothing.answer.status !== 200 || rows.items.length > 0)
      throw new Error('The read after the event still brought one. Run it again.')
    w.kept.save('eventos-vazia', nothing.request, nothing.answer)
    return
  }
  throw new Error('No free and private event came. Run it again.')
}

/** The refusals the double answers with, each asked on purpose. */
export async function refusals(w: World, access: string): Promise<void> {
  await recordedRead(w, 'recusa-chave-errada', { maxResults: 1 }, WRONG)
  const old = new Date(w.s.now().getTime() - 60 * 24 * 60 * MINUTE_MS).toISOString()
  await recordedRead(w, 'recusa-instante-antigo', { updatedMin: old }, access)
  const exchange = { code: WRONG, redirectUri: w.door.redirectUri, verifier: WRONG.repeat(3) }
  await granted(w, 'recusa-codigo', codeRequest(w.auth, w.s.app, exchange))
  const stranger = { clientId: w.s.app.clientId, clientSecret: WRONG }
  await granted(w, 'recusa-segredo', codeRequest(w.auth, stranger, exchange))
  await granted(w, 'recusa-renovacao', refreshRequest(w.auth, w.s.app, WRONG))
}
