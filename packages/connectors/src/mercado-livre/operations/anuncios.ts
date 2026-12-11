import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import {
  chain,
  defineRoute,
  ids,
  Limit,
  Offset,
  PathId,
  SCROLL_TTL_MS,
  Scan,
  scanAlone,
  searchTypeOf,
  sellerOf,
} from './route.ts'

export const anuncios = defineRoute({
  id: 'anuncios',
  subject: 'anuncios',
  docs: 'itens-e-buscas',
  summary: {
    'pt-BR':
      'Lista os ids dos anúncios do vendedor, filtrando por status ou SKU, uma página por chamada (até 100). Com `scan` a busca é uma varredura que passa de mil: a primeira página manda `scan`, e a resposta traz o `seguinte` (o `scrollId` da próxima, que vale 5 minutos).',
    en: "Lists the ids of the seller's listings, filtered by status or SKU, one page per call (up to 100). With `scan` the search is a scan that goes past a thousand: the first page sends `scan`, and the answer brings `seguinte` (the `scrollId` of the next one, valid for 5 minutes).",
  },
  label: { 'pt-BR': 'Anúncios', en: 'Listings' },
  input: z
    .object({
      status: z
        .enum(['active', 'paused', 'closed', 'under_review', 'inactive', 'pending'])
        .optional(),
      sku: z.string().min(1).max(100).optional(),
      offset: Offset.optional(),
      ...Scan,
      limit: Limit(100),
    })
    .refine(scanAlone.check, scanAlone.issue),
  rowsAt: 'results',
  list: {
    paging: {
      ...{ kind: 'CURSOR', cursor: 'scrollId', limit: 'limit', max: 100 },
      ...{ start: { scan: true }, ttlMs: SCROLL_TTL_MS },
    },
    changed: null,
  },
  probe: () => ({ limit: 5 }),
  request: (input, account) =>
    get(`/users/${sellerOf(account)}/items/search`, {
      status: input.status,
      seller_sku: input.sku,
      search_type: searchTypeOf(input),
      scroll_id: input.scrollId,
      offset: input.offset,
      limit: input.limit,
    }),
})

export const anunciosDetalhe = defineRoute({
  id: 'anunciosDetalhe',
  subject: 'anuncios',
  docs: 'itens-e-buscas',
  summary: {
    'pt-BR':
      'Mostra o detalhe de até 20 anúncios de uma vez: título, preço, estoque, vendidos, status, categoria e tipo. Cada item vem com o seu código; um 404 num item é daquele id.',
    en: 'Shows the detail of up to 20 listings at once: title, price, stock, sold, status, category and type. Each item comes with its own code; a 404 on an item belongs to that id.',
  },
  label: { 'pt-BR': 'Detalhe dos anúncios', en: 'Listing details' },
  input: z.object({ ids: z.array(PathId).min(1).max(20) }),
  rowsAt: null,
  from: [anuncios.id],
  probe: (earlier) => {
    const found = ids(earlier, anuncios.id, 'id', 20)
    return found.length === 0 ? null : { ids: found }
  },
  request: (input) => get('/items/bulk', { ids: input.ids.join(',') }),
})

const ofItem = {
  input: z.object({ itemId: PathId }),
  rowsAt: null,
  from: [anuncios.id],
  probe: chain(anuncios.id, 'id', (itemId) => ({ itemId })),
}

export const descricao = defineRoute({
  id: 'descricao',
  subject: 'anuncios',
  docs: 'descricao-de-produtos',
  summary: {
    'pt-BR': 'Mostra a descrição, em texto, de um anúncio.',
    en: 'Shows the description, as text, of a listing.',
  },
  label: { 'pt-BR': 'Descrição', en: 'Description' },
  ...ofItem,
  request: (input) => get(`/items/${input.itemId}/description`),
})

export const estoque = defineRoute({
  id: 'estoque',
  subject: 'anuncios',
  docs: 'convivencia-full-e-flex',
  summary: {
    'pt-BR':
      'Mostra o estoque de um produto do usuário por depósito (próprio, Full, ...). O limite é de 100 chamadas por minuto.',
    en: "Shows the stock of one of the user's products by warehouse (own, Full, ...). The limit is 100 calls per minute.",
  },
  label: { 'pt-BR': 'Estoque', en: 'Stock' },
  input: z.object({ userProductId: PathId }),
  rowsAt: null,
  from: [anunciosDetalhe.id],
  probe: chain(anunciosDetalhe.id, 'body.user_product_id', (userProductId) => ({
    userProductId,
  })),
  request: (input) => get(`/user-products/${input.userProductId}/stock`),
})

export const qualidade = defineRoute({
  id: 'qualidade',
  subject: 'anuncios',
  docs: 'qualidade-das-publicacoes',
  summary: {
    'pt-BR': 'Mostra a nota de qualidade de um anúncio (0 a 100), o nível e quando foi calculada.',
    en: 'Shows the quality score of a listing (0 to 100), its level and when it was calculated.',
  },
  label: { 'pt-BR': 'Qualidade', en: 'Quality' },
  ...ofItem,
  request: (input) => get(`/item/${input.itemId}/performance`),
})
