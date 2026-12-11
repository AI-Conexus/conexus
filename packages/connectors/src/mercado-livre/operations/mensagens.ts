import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { chain, defineRoute, Limit, Offset, PathId, sellerOf } from './route.ts'
import { pacote } from './vendas.ts'

export const mensagensNaoLidas = defineRoute({
  id: 'mensagensNaoLidas',
  subject: 'mensagens',
  docs: 'mensagens-pendentes',
  summary: {
    'pt-BR': 'Conta as mensagens de pós-venda ainda não lidas do vendedor, por pedido ou pacote.',
    en: "Counts the seller's post-sale messages still unread, by order or pack.",
  },
  label: { 'pt-BR': 'Mensagens não lidas', en: 'Unread messages' },
  input: z.object({}),
  rowsAt: 'results',
  probe: () => ({}),
  request: () => get('/messages/unread', { role: 'seller', tag: 'post_sale' }),
})

export const mensagensDoPacote = defineRoute({
  id: 'mensagensDoPacote',
  subject: 'mensagens',
  docs: 'mensagens-post-venda',
  summary: {
    'pt-BR':
      'Lê as mensagens de pós-venda de um pacote. A leitura nunca marca como lida: manda sempre mark_as_read=false.',
    en: 'Reads the post-sale messages of a pack. The read never marks them as read: it always sends mark_as_read=false.',
  },
  label: { 'pt-BR': 'Mensagens do pacote', en: 'Pack messages' },
  input: z.object({
    packId: PathId,
    offset: Offset.optional(),
    limit: Limit(100).optional(),
  }),
  rowsAt: 'messages',
  from: [pacote.id],
  probe: chain(pacote.id, 'id', (packId) => ({ packId })),
  request: (input, account) =>
    get(`/messages/packs/${input.packId}/sellers/${sellerOf(account)}`, {
      tag: 'post_sale',
      mark_as_read: false,
      offset: input.offset,
      limit: input.limit,
    }),
})
