// What the Gmail session (`record-gmail.ts`) reads of the mailbox and keeps (testing T29): the mails of
// each kind, a period, the metadata, labels, a thread, the history, an attachment, and the changes
// the person makes while the script watches. Every call goes through the Agenda session's `sent`.
import type { ProviderRequest } from '@conexus/connectors'
import { toRequest } from '@conexus/connectors'
import { z } from 'zod'
import type { World } from './record-google-agenda-calls.ts'
import type { Sent } from './record-google-agenda-wire.ts'
import { sent } from './record-google-agenda-wire.ts'

export const MESSAGES = '/gmail/v1/users/me/messages'
export const PROFILE = '/gmail/v1/users/me/profile'
export const HISTORY = '/gmail/v1/users/me/history'
export const SCAN_ROWS = 50

export type Findings = {
  renewalEndsPreviousKey: boolean
  secondLoginEndsFirstRenewal: boolean
  gmailLoginEndsAgendaKey: boolean
  attachmentIdChangesBetweenReads: boolean | null
  answersAtWwwGoogleapis: boolean
  newRefreshKeySent: boolean
  /** The history after the person's changes names a label change and a permanent delete. */
  historyShowsLabelChange: boolean
  historyShowsDelete: boolean
  /** The mail kinds the account lacked: send one and run again. */
  missing: string[]
}

const Changes = z.looseObject({
  history: z
    .array(
      z.looseObject({
        messagesDeleted: z.array(z.unknown()).default([]),
        labelsAdded: z.array(z.unknown()).default([]),
        labelsRemoved: z.array(z.unknown()).default([]),
      }),
    )
    .default([]),
})
const Profile = z.looseObject({ historyId: z.string() })

export const Listed = z.looseObject({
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

export function get(path: `/${string}`, query: Record<string, string>): ProviderRequest {
  return { method: 'GET', path, query, body: undefined }
}

export async function call(w: World, request: ProviderRequest, access: string): Promise<Sent> {
  return sent(w.s, toRequest(w.s.connector, request, access))
}

export async function recordedCall(
  w: World,
  name: string,
  request: ProviderRequest,
  access: string,
): Promise<Sent> {
  const answer = await call(w, request, access)
  w.kept.save(name, request, answer)
  return answer
}

export type Found = Readonly<{
  text: z.infer<typeof Message> | null
  attached: { id: string; attachmentId: string } | null
}>

/** Reads the first rows of the account and keeps one mail of each kind the double needs. */
export async function recordedMails(w: World, access: string, findings: Findings): Promise<Found> {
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
      await recordedCall(w, 'historico', get(HISTORY, { startHistoryId: text.historyId }), access)
  }
  // A start so old that Gmail no longer keeps it: the 404 a lake source must answer with a full read.
  await recordedCall(w, 'historico-expirado', get(HISTORY, { startHistoryId: '1' }), access)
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

const CHANGE_TRIES = 3

/**
 * What a lake copy must see to follow a mailbox: the person changes a label and permanently deletes
 * one test mail, and the history since just before shows both.
 */
async function changesRecorded(w: World, access: string, findings: Findings): Promise<void> {
  const profile = Profile.parse((await recordedCall(w, 'perfil', get(PROFILE, {}), access)).body)
  let ask =
    'In the test Gmail, STAR one mail (or change its label) and DELETE FOREVER one test mail, then click'
  for (let attempt = 1; attempt <= CHANGE_TRIES; attempt += 1) {
    const click = w.door.click()
    w.door.tell(`${ask} <a href="/done">I did it</a>.`)
    w.s.say(`\n>> In the browser (${w.door.origin}): ${ask} "I did it".`)
    await click
    const request = get(HISTORY, { startHistoryId: profile.historyId })
    const answer = await recordedCall(w, 'historico-mudancas', request, access)
    const rows = Changes.safeParse(answer.body)
    const history = rows.success ? rows.data.history : []
    findings.historyShowsLabelChange = history.some(
      (row) => row.labelsAdded.length > 0 || row.labelsRemoved.length > 0,
    )
    findings.historyShowsDelete = history.some((row) => row.messagesDeleted.length > 0)
    if (findings.historyShowsLabelChange && findings.historyShowsDelete) return
    ask =
      'The history still lacks a label change or a permanent delete. Do the missing one, then click'
  }
}

/** The reads of a lake source, and then the changes the person makes while the script watches. */
export async function lakeReads(w: World, access: string, found: Found, findings: Findings) {
  await etlReads(w, access, found)
  await changesRecorded(w, access, findings)
}

export function emptyFindings(): Findings {
  return {
    renewalEndsPreviousKey: false,
    secondLoginEndsFirstRenewal: false,
    gmailLoginEndsAgendaKey: false,
    attachmentIdChangesBetweenReads: null,
    answersAtWwwGoogleapis: false,
    newRefreshKeySent: false,
    historyShowsLabelChange: false,
    historyShowsDelete: false,
    missing: [],
  }
}
