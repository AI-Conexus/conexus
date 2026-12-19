import type { Answered, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import { defineOperation, get, Instant, nativeOf, shapeOf } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleFailureOf, googleLocated } from '../../google.ts'

/** developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list: `maxResults` is at most 500. */
const PAGE_ROWS = 500

/** Google documents no age for a page token; the recording of a token read 2 and 24 hours later says more. */
const CURSOR_NEVER_EXPIRES = Number.MAX_SAFE_INTEGER

/** The list: the ids of a page, and no `messages` key at all when nothing matches. */
const Page = z.looseObject({
  messages: z
    .array(z.looseObject({ id: z.string().min(1).max(64), threadId: z.string().min(1) }))
    .default([]),
  nextPageToken: z.string().min(1).max(4000).optional(),
})

const output = Page.transform(
  (page): Rows => ({
    linhas: page.messages.map(({ id, threadId }) => ({ id, threadId })),
    temMais: page.nextPageToken !== undefined,
    ...(page.nextPageToken === undefined ? {} : { seguinte: page.nextPageToken }),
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
  return parsed.data.linhas.length === 0
    ? { kind: 'OK', value: parsed.data, empty: true }
    : { kind: 'OK', value: parsed.data }
}

/** Gmail's `after:` and `before:` take whole seconds. */
function seconds(instant: string): number {
  return Math.floor(Date.parse(instant) / 1000)
}

export const mensagens = defineOperation({
  id: 'mensagens',
  class: 'read',
  subject: 'mensagens',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os ids das mensagens da caixa (sem spam nem lixeira), uma página por chamada (até 500); `pageToken` traz a página seguinte, devolvida em `seguinte`, e `desde` e `ate` limitam pela data de chegada. Cada id se lê com `mensagem`.',
    en: 'Lists the ids of the mailbox messages (no spam or trash), one page per call (up to 500); `pageToken` brings the next page, returned in `seguinte`, and `desde` and `ate` limit by arrival date. Each id is read with `mensagem`.',
  },
  label: { 'pt-BR': 'Mensagens', en: 'Messages' },
  input: z.object({
    pageToken: z.string().min(1).max(4000).optional(),
    maxResults: z.number().int().min(1).max(PAGE_ROWS).optional(),
    desde: Instant.optional(),
    ate: Instant.optional(),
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
    // The list rows are ids only: the arrival date is in `mensagem`, so the list names no changed field.
    changed: null,
  },
  output,
  answer,
  probe: () => ({ maxResults: 5 }),
  // The search words `after:` and `before:` are the ones of Gmail's own search box (support.google.com/mail/answer/7190).
  request: (input) => {
    const words = [
      input.desde === undefined ? [] : [`after:${seconds(input.desde)}`],
      input.ate === undefined ? [] : [`before:${seconds(input.ate)}`],
    ].flat()
    return get('/gmail/v1/users/me/messages', {
      includeSpamTrash: false,
      maxResults: input.maxResults,
      pageToken: input.pageToken,
      q: words.length === 0 ? undefined : words.join(' '),
    })
  },
})
