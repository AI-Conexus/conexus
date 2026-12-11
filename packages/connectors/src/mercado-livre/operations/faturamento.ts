import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { chain, defineRoute, Limit, Offset, PathId, sellerOf } from './route.ts'
import { firstOrder, pedidos } from './vendas.ts'

const DocumentType = z.enum(['BILL', 'CREDIT_NOTE'])

export const periodosDeFaturamento = defineRoute({
  id: 'periodosDeFaturamento',
  subject: 'faturamento',
  docs: 'relatorios-de-faturamento',
  summary: {
    'pt-BR':
      'Lista os períodos mensais de faturamento do Mercado Livre para o vendedor: a chave, as datas e os valores.',
    en: "Lists the seller's monthly Mercado Livre billing periods: the key, the dates and the amounts.",
  },
  label: { 'pt-BR': 'Períodos de faturamento', en: 'Billing periods' },
  input: z.object({
    documentType: DocumentType.optional(),
    offset: Offset.optional(),
    limit: Limit(12).optional(),
  }),
  rowsAt: 'results',
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 12, ceiling: null },
    changed: null,
  },
  probe: () => ({}),
  request: (input) =>
    get('/billing/integration/monthly/periods', {
      group: 'ML',
      document_type: input.documentType ?? 'BILL',
      offset: input.offset,
      limit: input.limit,
    }),
})

export const cobrancasDoPeriodo = defineRoute({
  id: 'cobrancasDoPeriodo',
  subject: 'faturamento',
  docs: 'relatorios-de-faturamento',
  summary: {
    'pt-BR':
      'Mostra o resumo de um período de faturamento numa linha: o período, o total, as cobranças e bonificações com o tipo e o valor, e o que foi pago.',
    en: 'Shows the summary of a billing period in one row: the period, the total, the charges and bonuses with type and amount, and what was paid.',
  },
  label: { 'pt-BR': 'Cobranças do período', en: 'Period charges' },
  input: z.object({ key: PathId, documentType: DocumentType.optional() }),
  rowsAt: null,
  from: [periodosDeFaturamento.id],
  probe: chain(periodosDeFaturamento.id, 'key', (key) => ({ key })),
  request: (input) =>
    get(`/billing/integration/periods/key/${input.key}/summary/details`, {
      group: 'ML',
      document_type: input.documentType ?? 'BILL',
    }),
})

export const notaFiscalDoPedido = defineRoute({
  id: 'notaFiscalDoPedido',
  subject: 'faturamento',
  docs: 'obtendo-nota-fiscal',
  summary: {
    'pt-BR':
      'Mostra a nota fiscal emitida para um pedido: série, número, status, data e o destinatário.',
    en: 'Shows the invoice issued for an order: series, number, status, date and the recipient.',
  },
  label: { 'pt-BR': 'Nota fiscal do pedido', en: 'Order invoice' },
  input: z.object({ orderId: PathId }),
  rowsAt: null,
  from: [pedidos.id],
  probe: firstOrder,
  request: (input, account) => get(`/users/${sellerOf(account)}/invoices/orders/${input.orderId}`),
})
