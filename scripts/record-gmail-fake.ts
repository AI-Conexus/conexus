// The stand-in for Google, Gmail and the person that the Gmail recorder's tests drive: invented
// bytes in the documented shapes. It proves the recorder, and none of these bodies is a recording.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { googleAgenda } from '../packages/connectors/src/google-agenda/definition.ts'
import { gmailSession } from './record-gmail.ts'
import { APP, person } from './record-google-agenda-fake.ts'
import { AgendaRaw } from './record-google-agenda-wire.ts'

export { APP }

const FOLDERS: string[] = []
const GMAIL = 'https://www.googleapis.com/auth/gmail.readonly'
const CALENDAR = 'https://www.googleapis.com/auth/calendar.events.readonly'

export function removeRawFolders(): void {
  for (const folder of FOLDERS) rmSync(folder, { recursive: true, force: true })
}

type Rules = Readonly<{
  renewalEndsKeys?: boolean
  mailBoxUnticked?: boolean
  gmailLoginEndsAgendaKey?: boolean
  newLoginEndsOldRenewals?: boolean
  attachmentIdChanges?: boolean
  noFileMail?: boolean
  /** The history never shows a permanent delete, or never a label change. */
  noDeleteInHistory?: boolean
  noLabelChangeInHistory?: boolean
  /** The person clicks "I did it" once before changing anything. */
  clicksEarly?: boolean
}>

function b64(text: string) {
  return Buffer.from(text).toString('base64url')
}

function mail(id: string, kind: 'text' | 'html' | 'file' | 'inline', reads: number) {
  const headers = [
    { name: 'From', value: 'Ana Silva <ana.silva@empresa-real.test>' },
    { name: 'Subject', value: `Proposta secreta ${id}` },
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
  attachmentReads: number
  changed: boolean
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
  if (state.renewals.get(form.get('refresh_token') ?? '') !== true)
    return oauthRefusal('invalid_grant', 400)
  if (state.rules.renewalEndsKeys) for (const key of state.keys.values()) key.ended = true
  return issue(state, GMAIL, null)
}

/** The scope the nth login is given: the Agenda, nothing, then the mail box unless it was left unticked. */
function scopeOf(state: State): string {
  const byLogin = ['', CALENDAR, '', state.rules.mailBoxUnticked ? '' : GMAIL]
  return byLogin[state.logins] ?? ''
}

function loggedIn(state: State, form: URLSearchParams): Response {
  if (!form.get('code')?.startsWith('code-invented')) return oauthRefusal('invalid_grant', 400)
  state.logins += 1
  if (state.rules.newLoginEndsOldRenewals)
    for (const name of state.renewals.keys()) state.renewals.set(name, false)
  if (state.rules.gmailLoginEndsAgendaKey && state.logins === 3)
    for (const key of state.keys.values()) key.ended = true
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

function more(state: State, url: URL): Response | null {
  const { pathname } = url
  if (pathname.endsWith('/labels'))
    return Response.json({
      labels: [
        { id: 'INBOX', name: 'INBOX', type: 'system' },
        { id: 'Label_1', name: 'Clientes Ana Silva', type: 'user' },
      ],
    })
  if (pathname.endsWith('/profile'))
    return Response.json({
      emailAddress: 'ana.silva@empresa-real.test',
      messagesTotal: 4,
      historyId: '7654321',
    })
  if (pathname.endsWith('/history'))
    return url.searchParams.get('startHistoryId') === '1'
      ? refusal(404, 'notFound')
      : Response.json({
          historyId: '7654399',
          history: [
            {
              id: '7654322',
              messagesAdded: [{ message: { id: 'real-message-1', labelIds: ['INBOX'] } }],
            },
            ...(state.changed && !state.rules.noLabelChangeInHistory
              ? [
                  {
                    id: '7654323',
                    labelsAdded: [{ message: { id: 'real-message-2' }, labelIds: ['STARRED'] }],
                  },
                ]
              : []),
            ...(state.changed && !state.rules.noDeleteInHistory
              ? [{ id: '7654324', messagesDeleted: [{ message: { id: 'real-message-3' } }] }]
              : []),
          ],
        })
  if (pathname.includes('/attachments/'))
    return Response.json({ size: 9, data: b64('%PDF Ana Silva') })
  if (pathname.includes('/threads/'))
    return Response.json({ id: 'real-thread-real-message-1', messages: [mailOf(state, 0, 1)] })
  return null
}

function gmail(state: State, url: URL): Response {
  const other = more(state, url)
  if (other !== null) return other
  const id = url.pathname.split('/messages/')[1]
  if (id === undefined) return listed(state, url)
  const at = mails(state).findIndex((row) => row.id === id)
  if (at < 0) return refusal(404, 'notFound')
  if (KINDS[at] === 'file') state.attachmentReads += 1
  const full = mailOf(state, at, state.rules.attachmentIdChanges ? state.attachmentReads : 1)
  if (url.searchParams.get('format') !== 'metadata') return Response.json(full)
  return Response.json({
    ...full,
    payload: { mimeType: full.payload.mimeType, headers: full.payload.headers },
  })
}

function api(state: State, request: Request, url: URL): Response {
  const key = state.keys.get(request.headers.get('authorization')?.slice('Bearer '.length) ?? '')
  if (key === undefined || key.ended) return refusal(401, 'authError')
  if (url.pathname === '/oauth2/v3/userinfo')
    return Response.json({
      sub: '998877665544332211009',
      email: 'ana.silva@empresa-real.test',
      name: 'Ana Silva',
      hd: 'empresa-real.test',
    })
  if (url.pathname.startsWith('/calendar/'))
    return key.scope.includes(CALENDAR)
      ? Response.json({ items: [] })
      : refusal(403, 'insufficientPermissions')
  return key.scope.includes(GMAIL) ? gmail(state, url) : refusal(403, 'insufficientPermissions')
}

function google(rules: Rules) {
  const state: State = {
    rules,
    keys: new Map(),
    renewals: new Map(),
    issued: 0,
    logins: 0,
    attachmentReads: 0,
    changed: false,
  }
  const seen: Request[] = []
  const fake: typeof fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input)
    seen.push(request.clone())
    const url = new URL(request.url)
    if (url.origin === 'https://oauth2.googleapis.com') return token(state, request)
    return api(state, request, url)
  }
  return {
    fake,
    seen,
    change() {
      state.changed = true
    },
  }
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
        browser = person(
          origin,
          { delete: () => world.change() },
          () => over,
          rules.clicksEarly === true,
        )
    },
    wait: async (ms) => {
      waited.push(ms)
    },
    now: () => new Date('2026-12-12T12:00:00.000Z'),
  }).finally(() => {
    over = true
  })
  const files = readdirSync(out)
  const text = files.map((name) => readFileSync(join(out, name), 'utf8')).join('\n')
  return { findings, files, text, out, said, waited, world, asked: await browser }
}

export function rawsOf(out: string) {
  return readdirSync(out)
    .filter((name) => name.endsWith('.raw.json'))
    .sort()
    .map((name) => AgendaRaw.parse(JSON.parse(readFileSync(join(out, name), 'utf8'))))
}
