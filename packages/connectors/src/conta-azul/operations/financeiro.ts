// The finance reads: open-api-finance at developers.contaazul.com/open-api-docs/open-api-finance.
import type { LocalizedText } from '@conexus/connector-sdk'
import { defineOperation, get, Instant, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { rowsAnswer } from '../answer.ts'
import { datedIn, saoPauloLocal } from '../time.ts'
import { DEFAULT_SIZE, firstIdOf, listRead, PathId, pageInput, pageOutput, SIZES } from './route.ts'

const DAY = z.iso.date()
const DAY_MS = 86_400_000

/** "Cada intervalo de data aceita no máximo 365 dias" (`obterReceitasPorFiltro`, `obterDespesasPorFiltro`). */
const MOST_DAYS = 365

type Span = Readonly<{ from?: string; to?: string }>

/** Both ends or neither, the end not before the start, at most 365 days apart. */
function spanRight({ from, to }: Span): boolean {
  if (from === undefined || to === undefined) return from === undefined && to === undefined
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS
  return days >= 0 && days <= MOST_DAYS
}

const Installments = z
  .object({
    ...pageInput(DEFAULT_SIZE),
    data_vencimento_de: DAY.optional(),
    data_vencimento_ate: DAY.optional(),
    data_alteracao_de: Instant.optional(),
    data_alteracao_ate: Instant.optional(),
  })
  .refine(
    (input) =>
      spanRight({ from: input.data_vencimento_de, to: input.data_vencimento_ate }) &&
      spanRight({ from: input.data_alteracao_de, to: input.data_alteracao_ate }),
    'Each span has both ends, the end not before the start, at most 365 days apart',
  )
  .refine(
    (input) => input.data_vencimento_de !== undefined || input.data_alteracao_de !== undefined,
    'Conta Azul asks one whole span: by due date or by change',
  )
type Installments = z.infer<typeof Installments>

const INSTALLMENTS = pageOutput({
  rows: 'itens',
  total: 'itens_totais',
  dated: ['data_alteracao', 'data_criacao'],
})

function local(instant: string | undefined): string | undefined {
  return instant === undefined ? undefined : saoPauloLocal(instant)
}

/** The change filter in São Paulo's hour with no offset, as the route asks. */
function installmentsRequest(path: `/${string}`, input: Installments) {
  return get(path, {
    pagina: input.pagina,
    tamanho_pagina: input.tamanho_pagina,
    data_vencimento_de: input.data_vencimento_de,
    data_vencimento_ate: input.data_vencimento_ate,
    data_alteracao_de: local(input.data_alteracao_de),
    data_alteracao_ate: local(input.data_alteracao_ate),
  })
}

/** The probe: the installments due in the month the double's rows fall in. */
const DUE = { data_vencimento_de: '2026-01-01', data_vencimento_ate: '2026-01-31' }

function installments(spec: {
  id: string
  path: `/${string}`
  label: LocalizedText
  summary: LocalizedText
}) {
  return listRead({
    ...spec,
    subject: 'financeiro',
    input: Installments,
    output: INSTALLMENTS,
    sizes: DEFAULT_SIZE,
    probe: () => ({ ...DUE, tamanho_pagina: 10 }),
    request: (input) => installmentsRequest(spec.path, input),
  })
}

const SPANS_PT =
  'pede um intervalo inteiro de vencimento (`data_vencimento_de` e `_ate`, datas) ou de alteração (`data_alteracao_de` e `_ate`, instantes), de até 365 dias; `pagina` traz a página pelo número, e `total` conta as parcelas'
const SPANS_EN =
  'asks one whole span of due date (`data_vencimento_de` and `_ate`, dates) or of change (`data_alteracao_de` and `_ate`, instants), of up to 365 days; `pagina` brings the page by its number, and `total` counts the installments'

export const contasAReceber = installments({
  id: 'contasAReceber',
  path: '/v1/financeiro/contas-a-receber',
  label: { 'pt-BR': 'Contas a receber', en: 'Receivables' },
  summary: {
    'pt-BR': `Lista as parcelas a receber, com cliente, valores pago e não pago, situação e datas; ${SPANS_PT}.`,
    en: `Lists the receivable installments, with customer, paid and unpaid amounts, status and dates; ${SPANS_EN}.`,
  },
})

export const contasAPagar = installments({
  id: 'contasAPagar',
  path: '/v1/financeiro/contas-a-pagar',
  label: { 'pt-BR': 'Contas a pagar', en: 'Payables' },
  summary: {
    'pt-BR': `Lista as parcelas a pagar, com fornecedor, valores pago e não pago, situação e datas; ${SPANS_PT}.`,
    en: `Lists the payable installments, with supplier, paid and unpaid amounts, status and dates; ${SPANS_EN}.`,
  },
})

const ONE_INSTALLMENT = z.record(z.string(), z.unknown()).transform((installment) =>
  Rows.parse({
    linhas: [datedIn(installment, ['data_alteracao'])],
    temMais: false,
  }),
)

/** One installment by its id, the payments (`baixas`) and the split (`evento.rateio`) inside it. */
export const parcela = defineOperation({
  id: 'parcela',
  class: 'read',
  subject: 'financeiro',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lê uma parcela a receber ou a pagar pelo `id`, com as baixas (os pagamentos), o rateio por categoria e centro de custo e a composição do valor.',
    en: 'Reads one receivable or payable installment by `id`, with its payments (`baixas`), its split by category and cost center and its amount breakdown.',
  },
  label: { 'pt-BR': 'Parcela', en: 'Installment' },
  input: z.object({ id: PathId }),
  output: ONE_INSTALLMENT,
  from: ['contasAReceber'],
  probe: (earlier) => {
    const id = firstIdOf(earlier, contasAReceber.id)
    return id === null ? null : { id }
  },
  request: (input) => get(`/v1/financeiro/parcelas/${encodeURIComponent(input.id)}`),
  answer: rowsAnswer(ONE_INSTALLMENT),
})

const Paged = z.object(pageInput(SIZES))

function registry(spec: {
  id: string
  path: `/${string}`
  label: LocalizedText
  summary: LocalizedText
}) {
  return listRead({
    id: spec.id,
    subject: 'financeiro',
    label: spec.label,
    summary: spec.summary,
    input: Paged,
    output: pageOutput({ rows: 'itens', total: 'itens_totais' }),
    sizes: SIZES,
    probe: () => ({ tamanho_pagina: 10 }),
    request: (input) =>
      get(spec.path, { pagina: input.pagina, tamanho_pagina: input.tamanho_pagina }),
  })
}

export const contasFinanceiras = registry({
  id: 'contasFinanceiras',
  path: '/v1/financeiro/contas-financeiras',
  label: { 'pt-BR': 'Contas financeiras', en: 'Financial accounts' },
  summary: {
    'pt-BR':
      'Lista as contas financeiras (bancos, caixa, cartões), com tipo, banco e se estão ativas; `pagina` traz a página pelo número.',
    en: 'Lists the financial accounts (banks, cash, cards), with type, bank and whether they are active; `pagina` brings the page by its number.',
  },
})

export const categorias = registry({
  id: 'categorias',
  path: '/v1/financeiro/categorias',
  label: { 'pt-BR': 'Categorias financeiras', en: 'Financial categories' },
  summary: {
    'pt-BR':
      'Lista as categorias financeiras, com o tipo, a categoria pai e a entrada no DRE; `pagina` traz a página pelo número.',
    en: 'Lists the financial categories, with their type, parent category and income statement line; `pagina` brings the page by its number.',
  },
})

export const centrosDeCusto = registry({
  id: 'centrosDeCusto',
  path: '/v1/financeiro/centros-de-custo',
  label: { 'pt-BR': 'Centros de custo', en: 'Cost centers' },
  summary: {
    'pt-BR':
      'Lista os centros de custo, com código e se estão ativos; `pagina` traz a página pelo número.',
    en: 'Lists the cost centers, with code and whether they are active; `pagina` brings the page by its number.',
  },
})

const DRE = z
  .looseObject({ itens: z.array(z.record(z.string(), z.unknown())) })
  .transform(({ itens }) => Rows.parse({ linhas: itens, temMais: false }))

/** The income statement's tree in one answer: the first-level lines, each with its `subitens`. */
export const categoriasDre = defineOperation({
  id: 'categoriasDre',
  class: 'read',
  subject: 'financeiro',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lê a estrutura do DRE: as linhas de primeiro nível, cada uma com as sublinhas (`subitens`) e as categorias financeiras ligadas a ela, numa resposta só.',
    en: 'Reads the income statement structure: the first-level lines, each with its sublines (`subitens`) and the financial categories linked to it, in one answer.',
  },
  label: { 'pt-BR': 'Estrutura do DRE', en: 'Income statement structure' },
  input: z.object({}),
  output: DRE,
  list: { paging: { kind: 'NONE' }, changed: null },
  probe: () => ({}),
  request: () => get('/v1/financeiro/categorias-dre'),
  answer: rowsAnswer(DRE),
})
