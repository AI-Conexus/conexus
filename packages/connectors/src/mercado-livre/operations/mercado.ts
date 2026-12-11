import { ExactNumber, get, valueAt } from '@conexus/connector-sdk'
import { z } from 'zod'
import { anunciosDetalhe } from './anuncios.ts'
import { chain, defineRoute, firstRowWith, PathId } from './route.ts'

export const tendencias = defineRoute({
  id: 'tendencias',
  subject: 'mercado',
  docs: 'tendencias',
  summary: {
    'pt-BR':
      'Lista as buscas em alta no Mercado Livre Brasil, com a palavra e o endereço da busca.',
    en: 'Lists the trending searches on Mercado Livre Brazil, with the keyword and the search address.',
  },
  label: { 'pt-BR': 'Tendências', en: 'Trends' },
  input: z.object({}),
  rowsAt: null,
  probe: () => ({}),
  request: () => get('/trends/MLB'),
})

export const maisVendidos = defineRoute({
  id: 'maisVendidos',
  subject: 'mercado',
  docs: 'mais-vendidos-no-mercado-livre',
  summary: {
    'pt-BR':
      'Lista os mais vendidos de uma categoria do Mercado Livre Brasil, na ordem, com o id e o tipo de cada um.',
    en: 'Lists the best sellers of a Mercado Livre Brazil category, in order, with the id and type of each.',
  },
  label: { 'pt-BR': 'Mais vendidos', en: 'Best sellers' },
  input: z.object({ categoryId: PathId }),
  rowsAt: 'content',
  from: [anunciosDetalhe.id],
  probe: chain(anunciosDetalhe.id, 'body.category_id', (categoryId) => ({
    categoryId,
  })),
  request: (input) => get(`/highlights/MLB/category/${input.categoryId}`),
})

export const tarifaDeVenda = defineRoute({
  id: 'tarifaDeVenda',
  subject: 'mercado',
  docs: 'comissao-por-vender',
  summary: {
    'pt-BR':
      'Calcula a tarifa de venda de um preço numa categoria e tipo de anúncio: o valor e a parte percentual e fixa.',
    en: 'Calculates the sale fee of a price in a category and listing type: the amount and its percentage and fixed parts.',
  },
  label: { 'pt-BR': 'Tarifa de venda', en: 'Sale fee' },
  input: z.object({
    price: z.number().positive().max(1_000_000_000),
    categoryId: PathId,
    listingTypeId: PathId,
  }),
  rowsAt: null,
  from: [anunciosDetalhe.id],
  probe: (earlier) => {
    const row = firstRowWith(earlier, anunciosDetalhe.id, [
      'body.price',
      'body.category_id',
      'body.listing_type_id',
    ])
    const price = ExactNumber.safeParse(row && valueAt(row, 'body.price')).data
    const categoryId = row && valueAt(row, 'body.category_id')
    const listingTypeId = row && valueAt(row, 'body.listing_type_id')
    return price !== undefined &&
      typeof categoryId === 'string' &&
      typeof listingTypeId === 'string'
      ? { price, categoryId, listingTypeId }
      : null
  },
  request: (input) =>
    get('/sites/MLB/listing_prices', {
      price: input.price,
      category_id: input.categoryId,
      listing_type_id: input.listingTypeId,
    }),
})
