// The records: open-api-person, open-api-inventory and open-api-service at developers.contaazul.com/open-api-docs.
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { DEFAULT_SIZE, listRead, pageInput, pageOutput, SIZES } from './route.ts'

const Paged = z.object(pageInput(SIZES))

export const pessoas = listRead({
  id: 'pessoas',
  subject: 'cadastros',
  label: { 'pt-BR': 'Pessoas', en: 'People' },
  summary: {
    'pt-BR':
      'Lista as pessoas: clientes, fornecedores e transportadoras, com documento, contato, perfis e se estão ativas; `pagina` traz a página pelo número, e `total` conta as pessoas.',
    en: 'Lists the people: customers, suppliers and carriers, with document, contact, profiles and whether they are active; `pagina` brings the page by its number, and `total` counts them.',
  },
  input: Paged,
  output: pageOutput({
    rows: 'items',
    total: 'totalItems',
    dated: ['data_alteracao', 'data_criacao'],
  }),
  sizes: SIZES,
  probe: () => ({ tamanho_pagina: 10 }),
  request: (input) =>
    get('/v1/pessoas', { pagina: input.pagina, tamanho_pagina: input.tamanho_pagina }),
})

export const produtos = listRead({
  id: 'produtos',
  subject: 'cadastros',
  label: { 'pt-BR': 'Produtos', en: 'Products' },
  summary: {
    'pt-BR':
      'Lista os produtos, com código, EAN, preço de venda, custo médio, saldo em estoque, situação e variações; `pagina` traz a página pelo número, e `total` conta os produtos.',
    en: 'Lists the products, with code, EAN, sale price, average cost, stock balance, status and variations; `pagina` brings the page by its number, and `total` counts them.',
  },
  input: Paged,
  output: pageOutput({ rows: 'items', total: 'totalItems' }),
  sizes: SIZES,
  probe: () => ({ tamanho_pagina: 10 }),
  request: (input) =>
    get('/v1/produtos', { pagina: input.pagina, tamanho_pagina: input.tamanho_pagina }),
})

export const servicos = listRead({
  id: 'servicos',
  subject: 'cadastros',
  label: { 'pt-BR': 'Serviços', en: 'Services' },
  summary: {
    'pt-BR':
      'Lista os serviços, com código, descrição, preço, custo, situação e o código do serviço municipal; `pagina` traz a página pelo número, e `total` conta os serviços.',
    en: 'Lists the services, with code, description, price, cost, status and municipal service code; `pagina` brings the page by its number, and `total` counts them.',
  },
  input: z.object(pageInput(DEFAULT_SIZE)),
  output: pageOutput({ rows: 'itens', total: 'paginacao.total_itens' }, true),
  sizes: DEFAULT_SIZE,
  probe: () => ({ tamanho_pagina: 10 }),
  request: (input) =>
    get('/v1/servicos', { pagina: input.pagina, tamanho_pagina: input.tamanho_pagina }),
})
