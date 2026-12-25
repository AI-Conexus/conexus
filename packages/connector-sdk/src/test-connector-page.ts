// The invented system's PAGE read, as a connector author copies it: a page by its number and one of the sizes the provider accepts.
import { defineOperation, get, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { reading } from './test-connector-reading.ts'

/** The sizes the invented provider takes, smallest first: each a multiple of the one before. */
export const SIZES = [10, 20, 50] as const

const Installments = z
  .looseObject({ itens: z.array(z.record(z.string(), z.unknown())), itens_totais: z.int().min(0) })
  .transform(({ itens, itens_totais }) =>
    Rows.parse({ linhas: itens, temMais: null, total: itens_totais }),
  )

const InstallmentsPage = z.object({
  pagina: z.int().min(1).optional(),
  tamanho: z.literal([...SIZES]).optional(),
})

export const parcelas = defineOperation({
  id: 'parcelas',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista as parcelas; `pagina` traz a página pelo número, e a resposta conta o total.',
    en: 'Lists the installments; `pagina` brings the page by its number, and the answer counts the total.',
  },
  label: { 'pt-BR': 'Parcelas', en: 'Installments' },
  input: InstallmentsPage,
  output: Installments,
  list: { paging: { kind: 'PAGE', page: 'pagina', size: 'tamanho', sizes: SIZES }, changed: null },
  probe: (): z.infer<typeof InstallmentsPage> => ({ pagina: 1, tamanho: 10 }),
  request: (input) => get('/parcelas', { pagina: input.pagina, tamanho: input.tamanho }),
  answer: reading(Installments),
})

/** The same read with an answer that reports no total: nothing can tell a full last page from one that goes on. */
export const uncounted = defineOperation({
  id: 'parcelas',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: { 'pt-BR': 'Parcelas sem total.', en: 'Installments with no total.' },
  label: { 'pt-BR': 'Parcelas', en: 'Installments' },
  input: z.object({ pagina: z.int().optional(), tamanho: z.int().optional() }),
  output: Rows,
  list: {
    paging: { kind: 'PAGE', page: 'pagina', size: 'tamanho', sizes: [10, 20, 50] },
    changed: null,
  },
  probe: () => ({}),
  request: (input) => get('/parcelas', input),
  answer: (answer) => ({
    kind: 'OK',
    value: {
      linhas: z
        .looseObject({ itens: z.array(z.record(z.string(), z.unknown())) })
        .parse(answer.body).itens,
      temMais: null,
    },
  }),
})
