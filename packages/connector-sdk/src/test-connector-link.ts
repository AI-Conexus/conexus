// The invented system's two LINK reads, as a connector author copies them: the next page is the full URL the provider returns.
import { continued, defineOperation, get, nextLinkOf, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { reading } from './test-connector-reading.ts'

/** A list read whose next page is the full URL the provider returns, in the body (Graph's `@odata.nextLink`): `link` carries it back, `continued` sends it as it came. */
const Ledger = z
  .looseObject({
    items: z.array(z.record(z.string(), z.unknown())),
    proxima: z.string().min(1).max(4000).optional(),
  })
  .transform(({ items, proxima }) =>
    Rows.parse({
      linhas: items,
      temMais: proxima !== undefined,
      ...(proxima === undefined ? {} : { seguinte: proxima }),
    }),
  )

const LedgerPage = z.object({
  link: z.string().min(1).max(4000).optional(),
  limit: z.int().min(1).max(10).optional(),
})

export const lancamentos = defineOperation({
  id: 'lancamentos',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista os lançamentos; `link` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the entries; `link` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Lançamentos', en: 'Entries' },
  input: LedgerPage,
  output: Ledger,
  list: { paging: { kind: 'LINK', link: 'link', limit: 'limit', max: 10 }, changed: null },
  probe: (): z.infer<typeof LedgerPage> => ({ limit: 5 }),
  request: (input) => continued(get('/lancamentos', { limit: input.limit }), input.link),
  answer: reading(Ledger),
})

/** The same, with the next page in the `Link` header (RFC 8288), where GitHub puts it. */
const History = z
  .looseObject({ items: z.array(z.record(z.string(), z.unknown())) })
  .transform(({ items }) => Rows.parse({ linhas: items, temMais: null }))

export const historico = defineOperation({
  id: 'historico',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista o histórico; `link` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the history; `link` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Histórico', en: 'History' },
  input: LedgerPage,
  output: History,
  list: { paging: { kind: 'LINK', link: 'link', limit: 'limit', max: 10 }, changed: null },
  probe: (): z.infer<typeof LedgerPage> => ({ limit: 5 }),
  request: (input) => continued(get('/historico', { limit: input.limit }), input.link),
  answer(answer) {
    const read = reading(History)(answer)
    if (read.kind !== 'OK') return read
    const next = nextLinkOf(answer.headers?.link)
    return {
      kind: 'OK',
      value: {
        ...read.value,
        temMais: next !== undefined,
        ...(next === undefined ? {} : { seguinte: next }),
      },
    }
  },
})
