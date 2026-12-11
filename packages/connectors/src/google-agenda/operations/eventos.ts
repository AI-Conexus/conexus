import type { Answered, Failure, Native, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import {
  defineOperation,
  failedBy,
  get,
  Instant,
  isOk,
  nativeOf,
  shapeOf,
} from '@conexus/connector-sdk'
import { z } from 'zod'

/** The error body of Google's APIs: `{ error: { code, message, status, errors: [{ reason }] } }`. */
const Refusal = z.looseObject({
  error: z.looseObject({
    message: z.string().optional(),
    status: z.string().optional(),
    errors: z
      .array(z.looseObject({ reason: z.string().optional(), message: z.string().optional() }))
      .optional(),
  }),
})

function located(body: unknown): Pick<Native, 'code' | 'message'> {
  const found = Refusal.safeParse(body)
  if (!found.success) return { code: null, message: null }
  const { error } = found.data
  // Google says the cause twice, in different words: both reach whoever reads the refusal.
  const said = new Set([error.message, ...(error.errors ?? []).map((one) => one.message)])
  said.delete(undefined)
  return {
    code: error.errors?.[0]?.reason ?? error.status ?? null,
    message: said.size === 0 ? null : [...said].join(' '),
  }
}

/**
 * Google says "slow down" with a 403 as well as a 429
 * (developers.google.com/workspace/calendar/api/guides/errors).
 */
const RATE_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded'])

/** A status outside 2xx: a 401 is a key ended early, the Hub renews once and repeats; a missing scope asks for a new login; a 403 for the rate is a wait; the rest is the core's table. */
function failureOf(answer: ProviderAnswer): Failure | null {
  if (isOk(answer.status)) return null
  const native = nativeOf(answer, located)
  if (answer.status === 401) return { kind: 'TOKEN_EXPIRED', native }
  // The calendar box left unticked at the login: only a new login grants it.
  if (native.code === 'insufficientPermissions') return { kind: 'AUTH_REFUSED', native }
  if (answer.status === 403 && native.code !== null && RATE_REASONS.has(native.code))
    return { kind: 'BUSY', native, waitMs: answer.retryAfterMs ?? null }
  return failedBy(answer, native)
}

const Page = z.looseObject({
  items: z.array(z.record(z.string(), z.unknown())),
  nextPageToken: z.string().min(1).max(4000).optional(),
})

/** Some old events say they were created in year 0000, an instant no table holds: it is left out. */
function dated(event: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const { created, ...rest } = event
  return typeof created === 'string' && created.startsWith('0000-') ? rest : event
}

const output = Page.transform(
  (page): Rows => ({
    linhas: page.items.map(dated),
    temMais: page.nextPageToken !== undefined,
    ...(page.nextPageToken === undefined ? {} : { seguinte: page.nextPageToken }),
  }),
)

function answer(answer: ProviderAnswer): Answered<Rows> {
  const failure = failureOf(answer)
  if (failure) return failure
  const parsed = output.safeParse(answer.body)
  if (!parsed.success)
    return {
      kind: 'UNREADABLE',
      native: { ...nativeOf(answer, located), reason: shapeOf(parsed.error, answer.body) },
    }
  return parsed.data.linhas.length === 0
    ? { kind: 'OK', value: parsed.data, empty: true }
    : { kind: 'OK', value: parsed.data }
}

const PAGE_ROWS = 2500

/** Google documents no age for a page token. */
const CURSOR_NEVER_EXPIRES = Number.MAX_SAFE_INTEGER

/**
 * What is asked of each event, and nothing else: no guest, organizer, creator or description ever
 * leaves Google.
 */
const FIELDS =
  'items(id,status,summary,location,eventType,recurringEventId,originalStartTime,start,end,created,updated,recurrence,transparency,visibility),nextPageToken'

export const eventos = defineOperation({
  id: 'eventos',
  class: 'read',
  subject: 'eventos',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os eventos da agenda principal (título, local, datas, situação e repetição), cancelados inclusive, uma página por chamada; `pageToken` traz a página seguinte, devolvida em `seguinte`, e `updatedMin` traz só o que mudou desde um instante.',
    en: 'Lists the events of the primary calendar (title, location, dates, status and recurrence), cancelled ones included, one page per call; `pageToken` brings the next page, returned in `seguinte`, and `updatedMin` brings only what changed since a given instant.',
  },
  label: { 'pt-BR': 'Eventos', en: 'Events' },
  input: z.object({
    pageToken: z.string().min(1).max(4000).optional(),
    maxResults: z.number().int().min(1).max(PAGE_ROWS).optional(),
    updatedMin: Instant.optional(),
  }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'pageToken',
      limit: 'maxResults',
      max: PAGE_ROWS,
      start: {},
      ttlMs: CURSOR_NEVER_EXPIRES,
    },
    changed: { input: 'updatedMin', field: 'updated' },
  },
  output,
  answer,
  probe: () => ({ maxResults: 5 }),
  // developers.google.com/workspace/calendar/api/v3/reference/events/list. A repeating event is one
  // row (`singleEvents=false`), and a deleted one still comes, as `cancelled`.
  request: (input) =>
    get('/calendar/v3/calendars/primary/events', {
      showDeleted: true,
      singleEvents: false,
      fields: FIELDS,
      maxResults: input.maxResults,
      pageToken: input.pageToken,
      updatedMin: input.updatedMin,
    }),
})
