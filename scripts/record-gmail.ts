// The one session `scripts/record-connector.ts` holds with Gmail (card #1670, unit #2202): the person
// signs in with the test account, the script measures what the card asks and keeps every body the
// double needs (testing T29). The terminal gets statuses and yes or no, never a mail (security S40).
// Gmail has no definition yet, so the calls are built here against the Agenda's login and origin
// (`https://www.googleapis.com`), which are Google's own; the login asks for the Gmail box instead.
import type { OAuth2CodeAuth, ProviderRequest } from '@conexus/connectors'
import { codeRequest, refreshRequest, toRequest } from '@conexus/connectors'
import { z } from 'zod'
import type { Granted, World } from './record-google-agenda-calls.ts'
import { granted, login } from './record-google-agenda-calls.ts'
import { localDoor } from './record-google-agenda-door.ts'
import type { Sent, Session } from './record-google-agenda-wire.ts'
import { Kept, MINUTE_MS, sent } from './record-google-agenda-wire.ts'

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly'
const MESSAGES = '/gmail/v1/users/me/messages'
const WRONG = 'wrong-value-0000'
const SETTLE_MS = 10 * MINUTE_MS
const SCAN_ROWS = 50

export type Findings = {
  renewalEndsPreviousKey: boolean
  secondLoginEndsFirstRenewal: boolean
  gmailLoginEndsAgendaKey: boolean
  attachmentIdChangesBetweenReads: boolean | null
  answersAtWwwGoogleapis: boolean
  newRefreshKeySent: boolean
  /** The mail kinds the account lacked: send one and run again. */
  missing: string[]
}

const Listed = z.looseObject({
  messages: z.array(z.looseObject({ id: z.string() })).default([]),
  nextPageToken: z.string().optional(),
})

type Part = {
  mimeType?: string | undefined
  filename?: string | undefined
  body?: { attachmentId?: string | undefined; data?: string | undefined } | undefined
  parts?: Part[] | undefined
}
const PartShape: z.ZodType<Part> = z.lazy(() =>
  z.looseObject({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    body: z
      .looseObject({ attachmentId: z.string().optional(), data: z.string().optional() })
      .optional(),
    parts: z.array(PartShape).optional(),
  }),
)
const Message = z.looseObject({
  id: z.string(),
  threadId: z.string().optional(),
  historyId: z.string().optional(),
  payload: PartShape.optional(),
})

const KINDS = ['email-texto', 'email-html', 'email-com-anexo', 'email-anexo-inline'] as const
type Kind = (typeof KINDS)[number]

function flat(part: Part | undefined): Part[] {
  return part === undefined ? [] : [part, ...(part.parts ?? []).flatMap(flat)]
}

/** What a mail is for the recordings: with a file (apart or inline in `data`), html only, or plain text. */
function kindsOf(payload: Part | undefined): Kind[] {
  const parts = flat(payload)
  const named = parts.filter((part) => (part.filename ?? '') !== '')
  const types = parts.map((part) => part.mimeType)
  return [
    ...(named.some((part) => part.body?.attachmentId !== undefined)
      ? ['email-com-anexo' as const]
      : []),
    ...(named.some((part) => part.body?.attachmentId === undefined && part.body?.data !== undefined)
      ? ['email-anexo-inline' as const]
      : []),
    ...(types.includes('text/plain') ? ['email-texto' as const] : []),
    ...(!types.includes('text/plain') && types.includes('text/html')
      ? ['email-html' as const]
      : []),
  ]
}

function get(path: `/${string}`, query: Record<string, string>): ProviderRequest {
  return { method: 'GET', path, query, body: undefined }
}

async function call(w: World, request: ProviderRequest, access: string): Promise<Sent> {
  return sent(w.s, toRequest(w.s.connector, request, access))
}

async function recordedCall(
  w: World,
  name: string,
  request: ProviderRequest,
  access: string,
): Promise<Sent> {
  const answer = await call(w, request, access)
  w.kept.save(name, request, answer)
  return answer
}

function worldOf(s: Session, door: Awaited<ReturnType<typeof localDoor>>): World {
  const { auth } = s.connector
  if (auth.kind !== 'oauth2_code') throw new Error('The connector has no OAuth login.')
  return { s, auth: gmailAuth(auth), door, kept: new Kept(s) }
}

function gmailAuth(auth: OAuth2CodeAuth): OAuth2CodeAuth {
  const params = { ...auth.authorize.params, scope: `openid email ${GMAIL_SCOPE}` }
  return { ...auth, authorize: { ...auth.authorize, params } }
}

/** A renewal key's answer, asked without keeping the body: only whether Google still honours it. */
async function renewalStatus(w: World, refresh: string): Promise<number> {
  const answer = await sent(
    w.s,
    toRequest(w.s.connector, refreshRequest(w.auth, w.s.app, refresh), null),
  )
  return answer.status
}

type Found = Readonly<{
  text: z.infer<typeof Message> | null
  attached: { id: string; attachmentId: string } | null
}>

/** Reads the first rows of the account and keeps one mail of each kind the double needs. */
async function recordedMails(w: World, access: string, findings: Findings): Promise<Found> {
  const rows = Listed.parse(
    (await call(w, get(MESSAGES, { maxResults: String(SCAN_ROWS) }), access)).body,
  ).messages
  const found = new Set<Kind>()
  let text: Found['text'] = null
  let attached: Found['attached'] = null
  for (const row of rows) {
    const request = get(`${MESSAGES}/${row.id}`, { format: 'full' })
    const answer = await call(w, request, access)
    const message = Message.safeParse(answer.body)
    if (answer.status !== 200 || !message.success) continue
    for (const kind of kindsOf(message.data.payload).filter((one) => !found.has(one))) {
      found.add(kind)
      w.kept.save(kind, request, answer)
      if (kind === 'email-texto') text = message.data
      if (kind !== 'email-com-anexo') continue
      const attachmentId = attachmentIds(answer.body)[0]
      if (attachmentId !== undefined) attached = { id: row.id, attachmentId }
      findings.attachmentIdChangesBetweenReads = await attachmentChanges(w, access, row.id, answer)
    }
  }
  findings.missing = KINDS.filter((kind) => !found.has(kind))
  return { text, attached }
}

/** What a lake source reads besides the mails: a period, the metadata, labels, a thread, the history, an attachment. */
async function etlReads(w: World, access: string, found: Found): Promise<void> {
  const day = 24 * 60 * 60
  const now = Math.floor(w.s.now().getTime() / 1000)
  await recordedCall(
    w,
    'emails-periodo',
    get(MESSAGES, { q: `after:${now - 365 * day} before:${now + day}`, maxResults: '2' }),
    access,
  )
  await recordedCall(w, 'rotulos', get('/gmail/v1/users/me/labels', {}), access)
  const { text, attached } = found
  if (text !== null) {
    const query = { format: 'metadata', metadataHeaders: 'From' }
    await recordedCall(w, 'email-metadata', get(`${MESSAGES}/${text.id}`, query), access)
    if (text.threadId !== undefined)
      await recordedCall(
        w,
        'conversa',
        get(`/gmail/v1/users/me/threads/${text.threadId}`, {}),
        access,
      )
    if (text.historyId !== undefined)
      await recordedCall(
        w,
        'historico',
        get('/gmail/v1/users/me/history', { startHistoryId: text.historyId }),
        access,
      )
  }
  // A start so old that Gmail no longer keeps it: the 404 a lake source must answer with a full read.
  await recordedCall(
    w,
    'historico-expirado',
    get('/gmail/v1/users/me/history', { startHistoryId: '1' }),
    access,
  )
  if (attached !== null)
    await recordedCall(
      w,
      'anexo',
      get(`${MESSAGES}/${attached.id}/attachments/${attached.attachmentId}`, {}),
      access,
    )
}

function attachmentIds(body: unknown): string[] {
  const message = Message.safeParse(body)
  return message.success
    ? flat(message.data.payload).flatMap((part) =>
        part.body?.attachmentId === undefined ? [] : [part.body.attachmentId],
      )
    : []
}

/** Reads the same mail again: whether an attachment's id is the same one. */
async function attachmentChanges(w: World, access: string, id: string, first: Sent) {
  const again = await call(w, get(`${MESSAGES}/${id}`, { format: 'full' }), access)
  return attachmentIds(first.body).join() !== attachmentIds(again.body).join()
}

/** Whether a renewal ends an earlier access key: any 401 on one says it does. */
async function renewalMeasured(w: World, first: Granted, findings: Findings): Promise<void> {
  const renewal = first.refresh
  if (renewal === null) throw new Error('Google sent no renewal key.')
  const statuses: number[] = []
  async function probe() {
    const answer = await call(w, get(MESSAGES, { maxResults: '1' }), first.access)
    statuses.push(answer.status)
    w.s.say(`  K1: status ${answer.status}`)
  }
  const second = await granted(w, 'renovacao', refreshRequest(w.auth, w.s.app, renewal))
  if (second.tokens?.refresh != null && second.tokens.refresh !== renewal)
    findings.newRefreshKeySent = true
  await probe()
  w.door.tell('Done: nothing more to do here. You may close this tab.')
  w.s.say('\n  waiting 10 minutes...')
  await w.s.wait(SETTLE_MS)
  await probe()
  findings.renewalEndsPreviousKey = statuses.includes(401) || second.status !== 200
}

async function refusals(w: World, access: string): Promise<void> {
  await recordedCall(w, 'recusa-chave-errada', get(MESSAGES, { maxResults: '1' }), WRONG)
  await recordedCall(
    w,
    'recusa-id-inexistente',
    get(`${MESSAGES}/${WRONG}`, { format: 'full' }),
    access,
  )
  const exchange = { code: WRONG, redirectUri: w.door.redirectUri, verifier: WRONG.repeat(3) }
  await granted(w, 'recusa-codigo', codeRequest(w.auth, w.s.app, exchange))
  const stranger = { clientId: w.s.app.clientId, clientSecret: WRONG }
  await granted(w, 'recusa-segredo', codeRequest(w.auth, stranger, exchange))
  await granted(w, 'recusa-renovacao', refreshRequest(w.auth, w.s.app, WRONG))
}

/** What an earlier login's keys still do after a later one. */
async function measuredAcrossLogins(
  w: World,
  earlier: Readonly<{ agenda: Granted; bare: Granted }>,
  findings: Findings,
): Promise<void> {
  const events = get('/calendar/v3/calendars/primary/events', { maxResults: '1' })
  findings.gmailLoginEndsAgendaKey = (await call(w, events, earlier.agenda.access)).status === 401
  if (earlier.bare.refresh !== null)
    findings.secondLoginEndsFirstRenewal = (await renewalStatus(w, earlier.bare.refresh)) !== 200
}

/**
 * The whole session: a login with the Agenda, a login without the Gmail box, and the one with it,
 * so that each later measure has its earlier key. Then the reads, the renewal, the refusals.
 */
export async function gmailSession(s: Session): Promise<Findings> {
  const door = await localDoor(s.port)
  s.say(`Open ${door.origin} in the browser signed in to the test account.`)
  const w = worldOf(s, door)
  const findings: Findings = {
    renewalEndsPreviousKey: false,
    secondLoginEndsFirstRenewal: false,
    gmailLoginEndsAgendaKey: false,
    attachmentIdChangesBetweenReads: null,
    answersAtWwwGoogleapis: false,
    newRefreshKeySent: false,
    missing: [],
  }
  try {
    const agenda = await login(
      w,
      'medida-agenda',
      `openid email ${CALENDAR_SCOPE}`,
      'Login 1 of 3: sign in with the test account, TICK the calendar box, and Continue.',
    )
    const bare = await login(
      w,
      'troca-sem-ler',
      'openid email',
      'Login 2 of 3: sign in again and Continue. It asks no mail access.',
    )
    await recordedCall(w, 'recusa-sem-ler', get(MESSAGES, { maxResults: '1' }), bare.access)
    const full = await login(
      w,
      'troca',
      null,
      'Login 3 of 3: sign in again, TICK the mail box, and Continue.',
    )
    if (!full.scope.split(' ').includes(GMAIL_SCOPE))
      throw new Error('The mail box was not ticked. Run it again and tick it.')
    const account = await recordedCall(w, 'conta', get('/oauth2/v3/userinfo', {}), full.access)
    if (account.status !== 200) throw new Error(`STOP: userinfo answered ${account.status}.`)
    const first = await recordedCall(w, 'emails-1', get(MESSAGES, { maxResults: '2' }), full.access)
    findings.answersAtWwwGoogleapis = first.status === 200
    const next = Listed.parse(first.body).nextPageToken
    if (next === undefined) throw new Error('The account has fewer than 3 mails. Send some.')
    await recordedCall(
      w,
      'emails-2',
      get(MESSAGES, { maxResults: '2', pageToken: next }),
      full.access,
    )
    await recordedCall(
      w,
      'emails-vazia',
      get(MESSAGES, { q: 'from:nobody-conexus@example.invalid', maxResults: '2' }),
      full.access,
    )
    await etlReads(w, full.access, await recordedMails(w, full.access, findings))
    await measuredAcrossLogins(w, { agenda, bare }, findings)
    await renewalMeasured(w, full, findings)
    await refusals(w, full.access)
    w.kept.write('findings.json', findings)
    return findings
  } finally {
    door.close()
  }
}
