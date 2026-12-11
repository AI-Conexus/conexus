import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { chain, defineRoute, Limit, Offset, PathId, sellerOf } from './route.ts'

export const reclamacoes = defineRoute({
  id: 'reclamacoes',
  subject: 'reclamacoes',
  docs: 'gerenciar-reclamacoes',
  summary: {
    'pt-BR':
      'Lista as reclamações em que o vendedor é o reclamado, por status (abertas por padrão), uma página por chamada (até 30).',
    en: 'Lists the claims filed against the seller, by status (open by default), one page per call (up to 30).',
  },
  label: { 'pt-BR': 'Reclamações', en: 'Claims' },
  input: z.object({
    status: z.enum(['opened', 'closed']).default('opened'),
    offset: Offset,
    limit: Limit(30),
  }),
  rowsAt: 'data',
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 30, ceiling: null },
    changed: null,
  },
  probe: () => ({ status: 'opened' as const, offset: 0, limit: 5 }),
  request: (input, account) =>
    get('/post-purchase/v1/claims/search', {
      'players.user_id': sellerOf(account),
      'players.role': 'respondent',
      status: input.status,
      offset: input.offset,
      limit: input.limit,
    }),
})

const ofClaim = {
  input: z.object({ claimId: PathId }),
  rowsAt: null,
  from: [reclamacoes.id],
  probe: chain(reclamacoes.id, 'id', (claimId) => ({ claimId })),
}

export const reclamacao = defineRoute({
  id: 'reclamacao',
  subject: 'reclamacoes',
  docs: 'gerenciar-reclamacoes',
  summary: {
    'pt-BR': 'Mostra uma reclamação pelo id: tipo, etapa, motivo, datas e a resolução quando há.',
    en: 'Shows a claim by its id: type, stage, reason, dates and the resolution when there is one.',
  },
  label: { 'pt-BR': 'Reclamação', en: 'Claim' },
  ...ofClaim,
  request: (input) => get(`/post-purchase/v1/claims/${input.claimId}`),
})

export const devolucao = defineRoute({
  id: 'devolucao',
  subject: 'reclamacoes',
  docs: 'gerenciar-devolucoes',
  summary: {
    'pt-BR': 'Mostra a devolução ligada a uma reclamação: status, tipo e datas.',
    en: 'Shows the return linked to a claim: status, type and dates.',
  },
  label: { 'pt-BR': 'Devolução', en: 'Return' },
  ...ofClaim,
  request: (input) => get(`/post-purchase/v2/claims/${input.claimId}/returns`),
})
