import { TextDecoder } from 'node:util'
import type { Answered, OperationId, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import { defineOperation, get, nativeOf, shapeOf } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleFailureOf, googleLocated } from '../../google.ts'
import { mensagens } from './mensagens.ts'

const Header = z.looseObject({ name: z.string(), value: z.string() })

type Part = {
  mimeType: string
  filename?: string | undefined
  headers?: z.infer<typeof Header>[] | undefined
  body?:
    | { size?: number | undefined; data?: string | undefined; attachmentId?: string | undefined }
    | undefined
  parts?: Part[] | undefined
}

/** A MIME part: Gmail nests them as deep as the mail is. */
const PartSchema: z.ZodType<Part> = z.lazy(() =>
  z.looseObject({
    mimeType: z.string(),
    filename: z.string().optional(),
    headers: z.array(Header).optional(),
    body: z
      .looseObject({
        size: z.number().int().optional(),
        data: z.string().optional(),
        attachmentId: z.string().optional(),
      })
      .optional(),
    parts: z.array(PartSchema).optional(),
  }),
)

/** `format=full`: developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages#Message. */
const Message = z.looseObject({
  id: z.string().min(1).max(64),
  threadId: z.string().min(1),
  labelIds: z.array(z.string()).default([]),
  sizeEstimate: z.number().int(),
  internalDate: z.string().regex(/^\d{1,16}$/),
  payload: PartSchema,
})
type Message = z.infer<typeof Message>

/** A header by its name, whatever the case (RFC 5322 §1.2.2), the first one when it repeats. */
function headerOf(part: Part, name: string): string | null {
  const wanted = name.toLowerCase()
  return part.headers?.find((header) => header.name.toLowerCase() === wanted)?.value ?? null
}

function* partsOf(part: Part): Generator<Part> {
  yield part
  for (const inner of part.parts ?? []) yield* partsOf(inner)
}

/** The decoder of the charset a part's `Content-Type` names; a name `TextDecoder` does not know (a RangeError) reads as UTF-8. */
function decoderOf(part: Part): TextDecoder {
  const named = /charset\s*=\s*"?([^";\s]+)/i.exec(headerOf(part, 'Content-Type') ?? '')?.[1]
  try {
    return new TextDecoder(named)
  } catch (error) {
    if (error instanceof RangeError) return new TextDecoder('utf-8')
    throw error
  }
}

/** The body of the first part of a type that is no attachment, decoded from base64url by its charset. */
function textOf(message: Message, mimeType: string): string | null {
  for (const part of partsOf(message.payload)) {
    const data = part.body?.data
    if (part.mimeType !== mimeType || (part.filename ?? '') !== '' || data === undefined) continue
    return decoderOf(part).decode(Buffer.from(data, 'base64url'))
  }
  return null
}

/** An attachment is a part with a file name; its bytes are never read, and `attachment_id` is null when the content came inline in `data`. */
function attachmentsOf(message: Message) {
  return [...partsOf(message.payload)]
    .filter((part) => (part.filename ?? '') !== '')
    .map((part) => ({
      filename: part.filename ?? '',
      mime_type: part.mimeType,
      size: part.body?.size ?? 0,
      attachment_id: part.body?.attachmentId ?? null,
    }))
}

const output = Message.transform(
  (message): Rows => ({
    linhas: [
      {
        id: message.id,
        thread_id: message.threadId,
        internal_date: new Date(Number(message.internalDate)).toISOString(),
        size_estimate: message.sizeEstimate,
        label_ids: message.labelIds,
        from: headerOf(message.payload, 'From'),
        to: headerOf(message.payload, 'To'),
        cc: headerOf(message.payload, 'Cc'),
        bcc: headerOf(message.payload, 'Bcc'),
        reply_to: headerOf(message.payload, 'Reply-To'),
        subject: headerOf(message.payload, 'Subject'),
        date: headerOf(message.payload, 'Date'),
        message_id: headerOf(message.payload, 'Message-ID'),
        in_reply_to: headerOf(message.payload, 'In-Reply-To'),
        text: textOf(message, 'text/plain'),
        html: textOf(message, 'text/html'),
        attachments: attachmentsOf(message),
      },
    ],
    temMais: false,
  }),
)

function answer(answer: ProviderAnswer): Answered<Rows> {
  const failure = googleFailureOf(answer)
  if (failure) return failure
  const parsed = output.safeParse(answer.body)
  if (!parsed.success)
    return {
      kind: 'UNREADABLE',
      native: { ...nativeOf(answer, googleLocated), reason: shapeOf(parsed.error, answer.body) },
    }
  return { kind: 'OK', value: parsed.data }
}

/** A Gmail id is hexadecimal; it goes into the path, so nothing else passes (C23). */
const MessageId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

function firstId(earlier: ReadonlyMap<OperationId, unknown>): string | undefined {
  const rows = earlier.get(mensagens.id)
  const found = z.object({ linhas: z.array(z.object({ id: MessageId })) }).safeParse(rows)
  return found.data?.linhas[0]?.id
}

export const mensagem = defineOperation({
  id: 'mensagem',
  class: 'read',
  subject: 'mensagens',
  idempotent: true,
  from: [mensagens.id],
  summary: {
    'pt-BR':
      'Lê uma mensagem pelo id (de `mensagens`): remetente, destinatários, assunto, data, rótulos, o texto e o HTML já decodificados e a lista de anexos (nome, tipo, tamanho), sem os bytes dos anexos.',
    en: 'Reads one message by its id (from `mensagens`): sender, recipients, subject, date, labels, the text and the HTML already decoded and the list of attachments (name, type, size), without the attachment bytes.',
  },
  label: { 'pt-BR': 'Mensagem', en: 'Message' },
  input: z.object({ id: MessageId }),
  output,
  answer,
  probe: (earlier) => {
    const id = firstId(earlier)
    return id === undefined ? null : { id }
  },
  // `format=full` brings the headers and the body parts; 60 quota units a read.
  request: (input) => get(`/gmail/v1/users/me/messages/${input.id}`, { format: 'full' }),
})
