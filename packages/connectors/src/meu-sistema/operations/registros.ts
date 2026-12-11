import type { Answered, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import {
  defineOperation,
  failedBy,
  get,
  isOk,
  locateOf,
  nativeOf,
  shapeOf,
} from '@conexus/connector-sdk'
import { z } from 'zod'

// docs.meu-sistema.invalid/registros: the fields of a page, its rows and its next cursor.
const output = z
  .looseObject({
    items: z.array(z.record(z.string(), z.unknown())),
    next: z.string().min(1).max(4000).optional(),
  })
  .transform(
    ({ items, next }): Rows => ({
      linhas: items,
      temMais: next !== undefined,
      ...(next === undefined ? {} : { seguinte: next }),
    }),
  )

function answer(answer: ProviderAnswer): Answered<Rows> {
  const native = nativeOf(answer, locateOf)
  // docs.meu-sistema.invalid/errors: how it says a key ended; the Hub renews once and repeats.
  if (answer.status === 401) return { kind: 'TOKEN_EXPIRED', native }
  if (!isOk(answer.status)) return failedBy(answer, native)
  const parsed = output.safeParse(answer.body)
  if (!parsed.success)
    return {
      kind: 'UNREADABLE',
      native: { ...native, reason: shapeOf(parsed.error, answer.body) },
    }
  return parsed.data.linhas.length === 0
    ? { kind: 'OK', value: parsed.data, empty: true }
    : { kind: 'OK', value: parsed.data }
}

// docs.meu-sistema.invalid/registros: the route, the most rows a page takes and a cursor's age.
const PAGE_ROWS = 100

// meu-sistema.invalid: the read's name, label and summary in Portuguese; the name is permanent once shipped.
export const registros = defineOperation({
  id: 'registros',
  class: 'read',
  subject: 'registros',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os registros, uma página por chamada; `cursor` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the records, one page per call; `cursor` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Registros', en: 'Records' },
  input: z.object({
    cursor: z.string().min(1).max(4000).optional(),
    limit: z.number().int().min(1).max(PAGE_ROWS).optional(),
  }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'cursor',
      limit: 'limit',
      max: PAGE_ROWS,
      start: {},
      ttlMs: Number.MAX_SAFE_INTEGER,
    },
    changed: null,
  },
  output,
  answer,
  probe: () => ({ limit: 5 }),
  request: (input) => get('/registros', { limit: input.limit, cursor: input.cursor }),
})
