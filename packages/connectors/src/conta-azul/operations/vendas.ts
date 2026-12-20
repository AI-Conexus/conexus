// The sales reads: sales-apis-openapi at developers.contaazul.com/docs/sales-apis-openapi.
import { get, Instant } from '@conexus/connector-sdk'
import { z } from 'zod'
import { saoPauloLocal } from '../time.ts'
import { firstIdOf, listRead, PathId, pageInput, pageOutput, SIZES } from './route.ts'

const Sales = z.object({
  ...pageInput(SIZES),
  data_alteracao_de: Instant.optional(),
  data_alteracao_ate: Instant.optional(),
})

const SALES = pageOutput({
  rows: 'itens',
  total: 'total_itens',
  dated: ['data_alteracao', 'criado_em'],
})

export const vendas = listRead({
  id: 'vendas',
  subject: 'vendas',
  label: { 'pt-BR': 'Vendas', en: 'Sales' },
  summary: {
    'pt-BR':
      'Lista as vendas, com número, data, cliente, situação, total e origem; `pagina` traz a página pelo número, `data_alteracao_de` e `data_alteracao_ate` trazem só as alteradas num intervalo, e `total` conta as vendas.',
    en: 'Lists the sales, with number, date, customer, status, total and origin; `pagina` brings the page by its number, `data_alteracao_de` and `data_alteracao_ate` bring only those changed within a span, and `total` counts the sales.',
  },
  input: Sales,
  output: SALES,
  sizes: SIZES,
  probe: () => ({ tamanho_pagina: 10 }),
  // "ISO 8601, São Paulo/GMT-3" (`searchVendas`): the instants go in São Paulo's hour.
  request: (input) =>
    get('/v1/venda/busca', {
      pagina: input.pagina,
      tamanho_pagina: input.tamanho_pagina,
      data_alteracao_de:
        input.data_alteracao_de === undefined ? undefined : saoPauloLocal(input.data_alteracao_de),
      data_alteracao_ate:
        input.data_alteracao_ate === undefined
          ? undefined
          : saoPauloLocal(input.data_alteracao_ate),
    }),
})

const Items = z.object({ id_venda: PathId, ...pageInput(SIZES) })

export const itensDeVenda = listRead({
  id: 'itensDeVenda',
  subject: 'vendas',
  label: { 'pt-BR': 'Itens de uma venda', en: 'Items of a sale' },
  summary: {
    'pt-BR':
      'Lista os itens de uma venda pelo `id_venda`: o produto ou serviço, a quantidade, o valor unitário e o custo; `pagina` traz a página pelo número.',
    en: 'Lists the items of one sale by `id_venda`: the product or service, the quantity, the unit price and the cost; `pagina` brings the page by its number.',
  },
  input: Items,
  output: pageOutput({ rows: 'itens', total: 'itens_totais' }),
  sizes: SIZES,
  from: ['vendas'],
  probe: (earlier) => {
    const id = firstIdOf(earlier, vendas.id)
    return id === null ? null : { id_venda: id, tamanho_pagina: 10 }
  },
  request: (input) =>
    get(`/v1/venda/${encodeURIComponent(input.id_venda)}/itens`, {
      pagina: input.pagina,
      tamanho_pagina: input.tamanho_pagina,
    }),
})
