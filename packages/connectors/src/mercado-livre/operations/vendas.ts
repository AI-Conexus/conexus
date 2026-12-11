import type { OperationId } from '@conexus/connector-sdk'
import { get, Instant } from '@conexus/connector-sdk'
import { z } from 'zod'
import { chain, defineRoute, firstId, Limit, Offset, PathId, sellerOf } from './route.ts'

export const pedidos = defineRoute({
  id: 'pedidos',
  subject: 'vendas',
  docs: 'pedidos-e-opinioes',
  summary: {
    'pt-BR':
      'Lista os pedidos do vendedor (status, datas, valores, itens e o envio), uma página por chamada (até 50). A janela dos pedidos é de 12 meses; use o status e as datas para filtrar, ou `changedFrom` para só o que mudou desde um instante.',
    en: "Lists the seller's orders (status, dates, amounts, items and shipment), one page per call (up to 50). Orders go back 12 months; use the status and dates to filter, or `changedFrom` for only what changed since a given instant.",
  },
  label: { 'pt-BR': 'Pedidos', en: 'Orders' },
  input: z.object({
    status: z
      .enum(['confirmed', 'payment_required', 'payment_in_process', 'paid', 'cancelled'])
      .optional(),
    dateFrom: Instant.optional(),
    dateTo: Instant.optional(),
    changedFrom: Instant.optional(),
    sort: z.enum(['date_asc', 'date_desc']).optional(),
    offset: Offset.optional(),
    limit: Limit(50).optional(),
  }),
  rowsAt: 'results',
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 50, ceiling: null },
    changed: { input: 'changedFrom', field: 'date_last_updated' },
  },
  probe: () => ({ offset: 0, limit: 5 }),
  request: (input, account) =>
    get('/orders/search', {
      seller: sellerOf(account),
      'order.status': input.status,
      'order.date_created.from': input.dateFrom,
      'order.date_created.to': input.dateTo,
      'order.date_last_updated.from': input.changedFrom,
      sort: input.sort,
      offset: input.offset,
      limit: input.limit,
    }),
})

export function firstOrder(earlier: ReadonlyMap<OperationId, unknown>) {
  const orderId = firstId(earlier, pedidos.id, 'id')
  return orderId === undefined ? null : { orderId }
}

export const pedido = defineRoute({
  id: 'pedido',
  subject: 'vendas',
  docs: 'gerenciamento-de-vendas',
  summary: {
    'pt-BR': 'Mostra um pedido pelo id: status, datas, valores, itens e o id do envio e do pacote.',
    en: 'Shows an order by its id: status, dates, amounts, items and the ids of the shipment and pack.',
  },
  label: { 'pt-BR': 'Pedido', en: 'Order' },
  input: z.object({ orderId: PathId }),
  rowsAt: null,
  from: [pedidos.id],
  probe: firstOrder,
  request: (input) => get(`/orders/${input.orderId}`),
})

export const pacote = defineRoute({
  id: 'pacote',
  subject: 'vendas',
  docs: 'gestao-packs',
  summary: {
    'pt-BR': 'Mostra um pacote (várias vendas de um comprador num envio só): os pedidos e o envio.',
    en: 'Shows a pack (several sales to one buyer in a single shipment): the orders and the shipment.',
  },
  label: { 'pt-BR': 'Pacote', en: 'Pack' },
  input: z.object({ packId: PathId }),
  rowsAt: null,
  from: [pedido.id],
  probe: chain(pedido.id, 'pack_id', (packId) => ({ packId })),
  request: (input) => get(`/packs/${input.packId}`),
})
