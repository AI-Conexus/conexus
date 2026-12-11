import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import {
  defineRoute,
  Limit,
  Offset,
  SCROLL_TTL_MS,
  Scan,
  scanAlone,
  searchTypeOf,
  sellerOf,
} from './route.ts'

export const perguntas = defineRoute({
  id: 'perguntas',
  subject: 'perguntas',
  docs: 'gerenciamento-perguntas-respostas',
  summary: {
    'pt-BR':
      'Lista as perguntas feitas nos anúncios do vendedor, com a resposta quando há, uma página por chamada (até 50). As sem resposta aparecem por 7 meses. Com `scan` a busca é uma varredura que passa de mil: a primeira página manda `scan`, e a resposta traz o `seguinte` (o `scrollId` da próxima, que vale 5 minutos).',
    en: "Lists the questions asked on the seller's listings, with the answer when there is one, one page per call (up to 50). Unanswered ones show for 7 months. With `scan` the search is a scan that goes past a thousand: the first page sends `scan`, and the answer brings `seguinte` (the `scrollId` of the next one, valid for 5 minutes).",
  },
  label: { 'pt-BR': 'Perguntas', en: 'Questions' },
  input: z
    .object({
      status: z
        .enum([
          'UNANSWERED',
          'ANSWERED',
          'CLOSED_UNANSWERED',
          'UNDER_REVIEW',
          'BANNED',
          'DELETED',
          'DISABLED',
        ])
        .optional(),
      offset: Offset.optional(),
      ...Scan,
      limit: Limit(50),
    })
    .refine(scanAlone.check, scanAlone.issue),
  rowsAt: 'questions',
  list: {
    paging: {
      ...{ kind: 'CURSOR', cursor: 'scrollId', limit: 'limit', max: 50 },
      ...{ start: { scan: true }, ttlMs: SCROLL_TTL_MS },
    },
    changed: null,
  },
  probe: () => ({ limit: 5 }),
  request: (input, account) =>
    get('/questions/search', {
      seller_id: sellerOf(account),
      api_version: 4,
      status: input.status,
      search_type: searchTypeOf(input),
      scroll_id: input.scrollId,
      offset: input.offset,
      limit: input.limit,
    }),
})

export const tempoDeResposta = defineRoute({
  id: 'tempoDeResposta',
  subject: 'perguntas',
  docs: 'gerenciamento-perguntas-respostas',
  summary: {
    'pt-BR': 'Mostra o tempo médio, em minutos, que o vendedor leva para responder as perguntas.',
    en: 'Shows the average time, in minutes, the seller takes to answer questions.',
  },
  label: { 'pt-BR': 'Tempo de resposta', en: 'Response time' },
  input: z.object({}),
  rowsAt: null,
  // gerenciamento-perguntas-respostas: a seller with no questions on their items gets this 404
  emptyNotFound: 'Response time not found for user id',
  probe: () => ({}),
  request: (_input, account) => get(`/users/${sellerOf(account)}/questions/response_time`),
})
