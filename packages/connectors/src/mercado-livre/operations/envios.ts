import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { anunciosDetalhe } from './anuncios.ts'
import { chain, defineRoute, PathId } from './route.ts'
import { pedido } from './vendas.ts'

export const envio = defineRoute({
  id: 'envio',
  subject: 'envios',
  docs: 'gerenciamento-de-envios',
  summary: {
    'pt-BR':
      'Mostra um envio no formato novo: status e substatus, o pedido, o código de rastreio, a logística e o destino (o endereço, o nome e o telefone de quem recebe).',
    en: 'Shows a shipment in the new format: status and substatus, the order, the tracking code, the logistics and the destination (the address, name and phone of the recipient).',
  },
  label: { 'pt-BR': 'Envio', en: 'Shipment' },
  input: z.object({ shipmentId: PathId }),
  rowsAt: null,
  from: [pedido.id],
  probe: chain(pedido.id, 'shipping.id', (shipmentId) => ({ shipmentId })),
  request: (input) => get(`/shipments/${input.shipmentId}`, {}, { 'x-format-new': 'true' }),
})

export const prazoDoEnvio = defineRoute({
  id: 'prazoDoEnvio',
  subject: 'envios',
  docs: 'gerenciamento-de-envios',
  summary: {
    'pt-BR': 'Mostra o prazo (SLA) de despacho de um envio: o serviço, o status e a data esperada.',
    en: 'Shows the dispatch deadline (SLA) of a shipment: the service, the status and the expected date.',
  },
  label: { 'pt-BR': 'Prazo do envio', en: 'Shipment deadline' },
  input: z.object({ shipmentId: PathId }),
  rowsAt: null,
  from: [envio.id],
  probe: chain(envio.id, 'id', (shipmentId) => ({ shipmentId })),
  request: (input) => get(`/shipments/${input.shipmentId}/sla`),
})

export const estoqueFull = defineRoute({
  id: 'estoqueFull',
  subject: 'envios',
  docs: 'envios-fulfillment',
  summary: {
    'pt-BR':
      'Mostra o estoque no Full de um inventário: o total, o disponível e o indisponível por motivo.',
    en: 'Shows the Full stock of an inventory: the total, the available and the unavailable by reason.',
  },
  label: { 'pt-BR': 'Estoque no Full', en: 'Full stock' },
  input: z.object({ inventoryId: PathId }),
  rowsAt: null,
  from: [anunciosDetalhe.id],
  probe: chain(anunciosDetalhe.id, 'body.inventory_id', (inventoryId) => ({
    inventoryId,
  })),
  request: (input) => get(`/inventories/${input.inventoryId}/stock/fulfillment`),
})
