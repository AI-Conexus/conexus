// The stand-in for Google, Gmail and the person that the Gmail recorder's tests drive: invented
// bytes in the documented shapes. It proves the recorder, and none of these bodies is a recording.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { googleAgenda } from '../packages/connectors/src/google-agenda/definition.ts'
import { gmailSession } from './record-gmail.ts'
import { pageTokenFollowUp } from './record-gmail-quota.ts'
import { APP, person } from './record-google-agenda-fake.ts'
import { AgendaRaw } from './record-google-agenda-wire.ts'

export { APP }

const FOLDERS: string[] = []
const GMAIL = 'https://www.googleapis.com/auth/gmail.readonly'

export function removeRawFolders(): void {
  for (const folder of FOLDERS) rmSync(folder, { recursive: true, force: true })
}

type Rules = Readonly<{
  renewalEndsKeys?: boolean
  mailBoxUnticked?: boolean
  noFileMail?: boolean
  /** Google never refuses for quota, or refuses without "Retry after" in the body. */
  noQuota?: boolean
  quotaWithoutRetryAfter?: boolean
  /** More than this many reads in flight answer 429 "Too many concurrent requests for user". */
  concurrencyLimit?: number
  /** After 20 reads, Google answers with this status and a body the recorder does not know. */
  strangeAnswerStatus?: number
  /** The second renewal is refused with invalid_grant. */
  secondRenewalRefused?: boolean
  /** A page token works twice (the session and the 2 hours), and not the third time. */
  pageTokenDiesAtTheThirdUse?: boolean
}>

function b64(text: string) {
  return Buffer.from(text).toString('base64url')
}

function mail(id: string, kind: 'text' | 'html' | 'file' | 'inline', reads: number) {
  const headers = [
    { name: 'From', value: 'Ana Silva <ana.silva@empresa-real.test>' },
    { name: 'To', value: 'Bia Souza <bia@empresa-real.test>' },
    { name: 'Cc', value: 'Carla <carla@empresa-real.test>' },
    { name: 'Bcc', value: 'Dani <dani@empresa-real.test>' },
    { name: 'Reply-To', value: 'Ana Silva <respostas@empresa-real.test>' },
    { name: 'Subject', value: `Proposta secreta ${id}` },
    { name: 'Date', value: 'Mon, 7 Dec 2026 10:00:00 -0300' },
    { name: 'Message-ID', value: `<${id}@mail.empresa-real.test>` },
    { name: 'In-Reply-To', value: '<anterior@mail.empresa-real.test>' },
    { name: 'Content-Type', value: 'multipart/mixed; boundary="Zuleica_fronteira"' },
    { name: 'Received', value: 'from mx.empresa-real.test ([203.0.113.7])' },
  ]
  function body(mimeType: string, text: string) {
    return { partId: '0', mimeType, filename: '', body: { size: text.length, data: b64(text) } }
  }
  const file = {
    partId: '1',
    mimeType: 'application/pdf',
    filename: 'Boleto Ana Silva.pdf',
    body: { size: 9, attachmentId: `real-attachment-${reads}` },
  }
  const parts = {
    text: [body('text/plain', 'Ola Ana Silva, CPF 123.456.789-00')],
    html: [body('text/html', '<p>Ola Ana Silva, tel (11) 98765-4321</p>')],
    file: [body('text/plain', 'Segue o boleto, Ana Silva'), file],
    inline: [
      body('text/plain', 'Nota de Ana Silva'),
      {
        partId: '1',
        mimeType: 'text/plain',
        filename: 'Nota Ana.txt',
        body: { size: 5, data: b64('Ana') },
      },
    ],
  }[kind]
  return {
    id,
    threadId: `real-thread-${id}`,
    historyId: '7654321',
    snippet: 'Ola Ana Silva',
    internalDate: '1796000000000',
    payload: { mimeType: 'multipart/mixed', headers, parts },
  }
}

const KINDS = ['text', 'html', 'file', 'inline'] as const

type Key = { scope: string; ended: boolean }
type State = {
  rules: Rules
  keys: Map<string, Key>
  renewals: Map<string, boolean>
  issued: number
  logins: number
  reads: number
  inFlight: number
  renewals2: number
  pageUses: number
}

function refusal(status: number, reason: string): Response {
  const message = `Refused for project 123456789012: ${reason}`
  return Response.json({ error: { code: status, message, errors: [{ reason }] } }, { status })
}

function oauthRefusal(error: string, status: number): Response {
  return Response.json({ error }, { status })
}

function issue(state: State, scope: string, refresh: string | null): Response {
  state.issued += 1
  const access = `access-invented-${state.issued}`
  state.keys.set(access, { scope, ended: false })
  if (refresh !== null) state.renewals.set(refresh, true)
  return Response.json({
    access_token: access,
    expires_in: 3599,
    token_type: 'Bearer',
    scope: `openid ${scope}`.trim(),
    ...(refresh === null ? {} : { refresh_token: refresh }),
    id_token: 'header.payload.signature-invented',
  })
}

function renewed(state: State, form: URLSearchParams): Response {
  state.renewals2 += 1
  if (state.rules.secondRenewalRefused && state.renewals2 === 2)
    return oauthRefusal('invalid_grant', 400)
  if (state.renewals.get(form.get('refresh_token') ?? '') !== true)
    return oauthRefusal('invalid_grant', 400)
  if (state.rules.renewalEndsKeys) for (const key of state.keys.values()) key.ended = true
  return issue(state, GMAIL, null)
}

/** The scope the nth login is given: nothing, then the mail box unless it was left unticked. */
function scopeOf(state: State): string {
  const byLogin = ['', '', state.rules.mailBoxUnticked ? '' : GMAIL]
  return byLogin[state.logins] ?? ''
}

function loggedIn(state: State, form: URLSearchParams): Response {
  if (!form.get('code')?.startsWith('code-invented')) return oauthRefusal('invalid_grant', 400)
  state.logins += 1
  return issue(state, scopeOf(state), `refresh-invented-${state.logins}`)
}

async function token(state: State, request: Request): Promise<Response> {
  const form = new URLSearchParams(await request.text())
  if (form.get('client_secret') !== APP.clientSecret) return oauthRefusal('invalid_client', 401)
  return form.get('grant_type') === 'refresh_token' ? renewed(state, form) : loggedIn(state, form)
}

function mails(state: State) {
  return KINDS.map((_kind, at) => mailOf(state, at, 0))
}

function mailOf(state: State, at: number, reads: number) {
  const kind = state.rules.noFileMail && KINDS[at] === 'file' ? 'text' : (KINDS[at] ?? 'text')
  return mail(`real-message-${at + 1}`, kind, reads)
}

function listed(state: State, url: URL): Response {
  const matching = url.searchParams.get('q') === null ? mails(state) : []
  const from = Number(url.searchParams.get('pageToken')?.slice('page-'.length) ?? 0)
  const size = Number(url.searchParams.get('maxResults') ?? 100)
  const next = from + size < matching.length ? { nextPageToken: `page-${from + size}` } : {}
  const messages = matching
    .slice(from, from + size)
    .map((row) => ({ id: row.id, threadId: row.threadId }))
  return Response.json({
    ...(messages.length > 0 ? { messages } : {}),
    ...next,
    resultSizeEstimate: matching.length,
  })
}

const LABELS = {
  labels: [
    { id: 'INBOX', name: 'INBOX', type: 'system' },
    { id: 'Label_1', name: 'Clientes Ana Silva', type: 'user' },
  ],
}
const PROFILE = {
  emailAddress: 'ana.silva@empresa-real.test',
  messagesTotal: 4,
  historyId: '7654321',
}

/** The quota refusal as Google documents it (developers.google.com/workspace/gmail/api/reference/quota): a 403. */
function quota(state: State): Response {
  const message = state.rules.quotaWithoutRetryAfter
    ? 'Rate Limit Exceeded'
    : 'User-rate limit exceeded. Retry after 2026-12-12T10:00:00.000Z'
  const reason = state.rules.quotaWithoutRetryAfter ? 'rateLimitExceeded' : 'userRateLimitExceeded'
  const errors = [{ message, domain: 'usageLimits', reason }]
  return Response.json({ error: { code: 403, message, errors } }, { status: 403 })
}

/** The 429 of parallel calls (developers.google.com/workspace/gmail/api/guides/handle-errors). */
function concurrent(): Response {
  const message = 'Too many concurrent requests for user'
  const errors = [{ message, domain: 'global', reason: 'rateLimitExceeded' }]
  return Response.json({ error: { code: 429, message, errors } }, { status: 429 })
}

/** 100 reads of `format=full` (60 units each) are the 6,000 units of a minute. */
const QUOTA_AFTER_READS = 100

async function message(state: State, id: string): Promise<Response> {
  state.inFlight += 1
  await new Promise((resolve) => setTimeout(resolve, 0))
  const crowded = state.inFlight > (state.rules.concurrencyLimit ?? Number.POSITIVE_INFINITY)
  state.inFlight -= 1
  if (crowded) return concurrent()
  state.reads += 1
  if (state.rules.strangeAnswerStatus !== undefined && state.reads > 20)
    return Response.json({ error: { message: 'x' } }, { status: state.rules.strangeAnswerStatus })
  if (!state.rules.noQuota && state.reads > QUOTA_AFTER_READS) return quota(state)
  const at = mails(state).findIndex((row) => row.id === id)
  return at < 0 ? refusal(404, 'notFound') : Response.json(mailOf(state, at, 1))
}

function gmail(state: State, url: URL): Response | Promise<Response> {
  if (url.pathname.endsWith('/labels')) return Response.json(LABELS)
  if (url.pathname.endsWith('/profile')) return Response.json(PROFILE)
  const id = url.pathname.split('/messages/')[1]
  if (id !== undefined) return message(state, id)
  if (url.searchParams.has('pageToken')) {
    state.pageUses += 1
    if (state.rules.pageTokenDiesAtTheThirdUse && state.pageUses > 2) return refusal(400, 'invalid')
  }
  return listed(state, url)
}

function api(state: State, request: Request, url: URL): Response | Promise<Response> {
  const key = state.keys.get(request.headers.get('authorization')?.slice('Bearer '.length) ?? '')
  if (key === undefined || key.ended) return refusal(401, 'authError')
  if (url.pathname === '/oauth2/v3/userinfo')
    return Response.json({
      sub: '998877665544332211009',
      email: 'ana.silva@empresa-real.test',
      name: 'Ana Silva',
      hd: 'empresa-real.test',
    })
  return key.scope.includes(GMAIL) ? gmail(state, url) : refusal(403, 'insufficientPermissions')
}

function google(rules: Rules) {
  const state: State = {
    rules,
    keys: new Map(),
    renewals: new Map(),
    issued: 0,
    logins: 0,
    reads: 0,
    inFlight: 0,
    renewals2: 0,
    pageUses: 0,
  }
  const seen: Request[] = []
  const fake: typeof fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input)
    seen.push(request.clone())
    const url = new URL(request.url)
    if (url.origin === 'https://oauth2.googleapis.com') return token(state, request)
    return api(state, request, url)
  }
  return { fake, seen }
}

export async function run(rules: Rules = {}) {
  const world = google(rules)
  const out = mkdtempSync(join(tmpdir(), 'gmail-raw-'))
  FOLDERS.push(out)
  const said: string[] = []
  const waited: number[] = []
  let over = false
  let browser: Promise<URL[]> = Promise.resolve([])
  const findings = await gmailSession({
    fetch: world.fake,
    connector: googleAgenda,
    app: APP,
    out,
    port: 0,
    say: (line) => {
      said.push(line)
      const origin = /^Open (http:\S+)/.exec(line)?.[1]
      if (origin !== undefined)
        browser = person(origin, { delete: () => undefined }, () => over, false)
    },
    wait: async (ms) => {
      waited.push(ms)
    },
    now: () => new Date('2026-12-12T12:00:00.000Z'),
  }).finally(() => {
    over = true
  })
  const files = readdirSync(out)
  // The follow-up state holds the renewal key by design, in a file of its own, mode 0600.
  const text = files
    .filter((name) => name !== 'pagetoken.state.json')
    .map((name) => readFileSync(join(out, name), 'utf8'))
    .join('\n')
  return { findings, files, text, out, said, waited, world, asked: await browser }
}

/** Every raw file, the measures' too, as the tests read them. */
export function rawsOf(out: string) {
  return readdirSync(out)
    .filter((name) => name.endsWith('.raw.json'))
    .sort()
    .map((name) => AgendaRaw.parse(JSON.parse(readFileSync(join(out, name), 'utf8'))))
}

/** The follow-up step, 2 or 24 hours later, on the same fake Google and the same raw folder. */
export function followUp(done: Awaited<ReturnType<typeof run>>, label: '2h' | '24h') {
  return pageTokenFollowUp(
    {
      fetch: done.world.fake,
      connector: googleAgenda,
      app: APP,
      out: done.out,
      port: 0,
      say: (line) => done.said.push(line),
      wait: async () => undefined,
      now: () => new Date('2026-12-12T14:00:00.000Z'),
    },
    label,
  )
}
