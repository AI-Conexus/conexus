// What the Gmail session (`record-gmail.ts`) reads of the mailbox and keeps (testing T29), by the
// cases of the card #2223: the pages, the period, the mails of each kind, the labels and the profile.
// Every call goes through the Agenda session's `sent`.
import type { ProviderRequest } from '@conexus/connectors'
import { toRequest } from '@conexus/connectors'
import { z } from 'zod'
import type { World } from './record-google-agenda-calls.ts'
import type { Sent } from './record-google-agenda-wire.ts'
import { sent } from './record-google-agenda-wire.ts'

export const MESSAGES = '/gmail/v1/users/me/messages'
const SCAN_ROWS = 50

export type Findings = {
  /** An access key answered 401 after a renewal. */
  renewalEndsPreviousKey: boolean
  newRefreshKeySent: boolean
  /** The burst got a quota refusal, and whether its body says "Retry after". */
  quotaRefusalObtained: boolean
  quotaBodyHasRetryAfter: boolean | null
  /** Google also refused the burst for concurrent calls (kept apart as `medida-concorrencia`). */
  concurrencyRefusalSeen: boolean
  /** An answer of the burst that is neither 200, quota nor concurrency stopped it (`medida-recusa-rajada`). */
  burstStoppedByOtherAnswer: boolean
  mailboxMessages: number | null
  /** The mail kinds the account lacked: send one and run again. */
  missing: string[]
}

export const Listed = z.looseObject({
  messages: z.array(z.looseObject({ id: z.string() })).default([]),
  nextPageToken: z.string().optional(),
})
const Profile = z.looseObject({ messagesTotal: z.number().optional() })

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
const Message = z.looseObject({ id: z.string(), payload: PartShape.optional() })

const KINDS = [
  'mensagem-texto',
  'mensagem-html',
  'mensagem-anexo',
  'mensagem-anexo-no-corpo',
] as const
type Kind = (typeof KINDS)[number]

function flat(part: Part | undefined): Part[] {
  return part === undefined ? [] : [part, ...(part.parts ?? []).flatMap(flat)]
}

/** What a mail is for the recordings: with a file (apart or in `data`), html only, or plain text. */
function kindsOf(payload: Part | undefined): Kind[] {
  const parts = flat(payload)
  const named = parts.filter((part) => (part.filename ?? '') !== '')
  const types = parts.map((part) => part.mimeType)
  return [
    ...(named.some((part) => part.body?.attachmentId !== undefined)
      ? ['mensagem-anexo' as const]
      : []),
    ...(named.some((part) => part.body?.attachmentId === undefined && part.body?.data !== undefined)
      ? ['mensagem-anexo-no-corpo' as const]
      : []),
    ...(types.includes('text/plain') ? ['mensagem-texto' as const] : []),
    ...(!types.includes('text/plain') && types.includes('text/html')
      ? ['mensagem-html' as const]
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

/** Reads the first rows of the account and keeps one mail of each kind; the first id is for the burst. */
export async function recordedMails(
  w: World,
  access: string,
  findings: Findings,
): Promise<string | null> {
  const rows = Listed.parse(
    (await call(w, get(MESSAGES, { maxResults: String(SCAN_ROWS) }), access)).body,
  ).messages
  const found = new Set<Kind>()
  for (const row of rows) {
    const request = get(`${MESSAGES}/${row.id}`, { format: 'full' })
    const answer = await call(w, request, access)
    const message = Message.safeParse(answer.body)
    if (answer.status !== 200 || !message.success) continue
    for (const kind of kindsOf(message.data.payload).filter((one) => !found.has(one))) {
      found.add(kind)
      w.kept.save(kind, request, answer)
    }
  }
  findings.missing = KINDS.filter((kind) => !found.has(kind))
  return rows[0]?.id ?? null
}

/** The reads of the card that need no mail: the period, the labels, the profile. */
export async function otherReads(w: World, access: string, findings: Findings): Promise<void> {
  const day = 24 * 60 * 60
  const now = Math.floor(w.s.now().getTime() / 1000)
  // The window the copy asks: 30 days, `before` one second after the end of the slice.
  const q = `after:${now - 30 * day} before:${now + 1}`
  await recordedCall(w, 'mensagens-janela', get(MESSAGES, { q, maxResults: '2' }), access)
  await recordedCall(w, 'rotulos', get('/gmail/v1/users/me/labels', {}), access)
  const profile = await recordedCall(w, 'perfil', get('/gmail/v1/users/me/profile', {}), access)
  const total = Profile.safeParse(profile.body)
  findings.mailboxMessages = total.success ? (total.data.messagesTotal ?? null) : null
}

export function emptyFindings(): Findings {
  return {
    renewalEndsPreviousKey: false,
    newRefreshKeySent: false,
    quotaRefusalObtained: false,
    quotaBodyHasRetryAfter: null,
    concurrencyRefusalSeen: false,
    burstStoppedByOtherAnswer: false,
    mailboxMessages: null,
    missing: [],
  }
}
