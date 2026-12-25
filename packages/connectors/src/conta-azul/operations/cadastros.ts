// The records: open-api-person, open-api-inventory and open-api-service at developers.contaazul.com/open-api-docs.
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { DEFAULT_SIZE, listRead, pageInput, pageOutput, SIZES } from './route.ts'

/**
 * The filters whose documented default hides rows (open-api-person `retornaPessoasPorFiltros`):
 * `tipo_perfil` is `Cliente`, `tipos_pessoa` is `Física` and `com_endereco` is `false` when not sent.
 * Whether Conta Azul applies those defaults is measure 4 of card #2245 (U3); until then a read names
 * the profile and the type it wants, and no table reads people.
 */
const People = z.object({
  ...pageInput(SIZES),
  tipo_perfil: z.enum(['Cliente', 'Fornecedor', 'Transportadora']).optional(),
  tipos_pessoa: z.enum(['Física', 'Jurídica', 'Estrangeira']).optional(),
  com_endereco: z.boolean().optional(),
})

export const pessoas = listRead({
  id: 'pessoas',
  subject: 'cadastros',
  label: { 'pt-BR': 'Pessoas', en: 'People' },
  summary: {
    'pt-BR':
      'Lista as pessoas de um perfil (`tipo_perfil`: Cliente, Fornecedor ou Transportadora) e de um tipo (`tipos_pessoa`: Física, Jurídica ou Estrangeira), com documento, contato, perfis e se estão ativas; sem eles, a Conta Azul documenta só clientes pessoa física; `com_endereco` pede as pessoas com endereço; `pagina` traz a página pelo número, e `total` conta as pessoas.',
    en: 'Lists the people of one profile (`tipo_perfil`: Cliente, Fornecedor or Transportadora) and one type (`tipos_pessoa`: Física, Jurídica or Estrangeira), with document, contact, profiles and whether they are active; without them Conta Azul documents individual customers only; `com_endereco` asks for the people with an address; `pagina` brings the page by its number, and `total` counts them.',
  },
  input: People,
  output: pageOutput({
    rows: 'items',
    total: 'totalItems',
    dated: ['data_alteracao', 'data_criacao'],
  }),
  sizes: SIZES,
  probe: (): z.infer<typeof People> => ({
    tamanho_pagina: 10,
    tipo_perfil: 'Cliente',
    tipos_pessoa: 'Física',
  }),
  request: (input) =>
    get('/v1/pessoas', {
      pagina: input.pagina,
      tamanho_pagina: input.tamanho_pagina,
      tipo_perfil: input.tipo_perfil,
      tipos_pessoa: input.tipos_pessoa,
      com_endereco: input.com_endereco,
    }),
})

/**
 * `status` is `ATIVO` when not sent (open-api-inventory `retornarListagemDeProdutos`), so a read
 * names the status it wants, and no table reads products until measure 4.
 */
const Products = z.object({
  ...pageInput(SIZES),
  status: z.enum(['ATIVO', 'INATIVO']).optional(),
})

export const produtos = listRead({
  id: 'produtos',
  subject: 'cadastros',
  label: { 'pt-BR': 'Produtos', en: 'Products' },
  summary: {
    'pt-BR':
      'Lista os produtos de uma situação (`status`: ATIVO ou INATIVO; sem ela, a Conta Azul documenta só os ativos), com código, EAN, preço de venda, custo médio, saldo em estoque e variações; `pagina` traz a página pelo número, e `total` conta os produtos.',
    en: 'Lists the products of one status (`status`: ATIVO or INATIVO; without it Conta Azul documents the active ones only), with code, EAN, sale price, average cost, stock balance and variations; `pagina` brings the page by its number, and `total` counts them.',
  },
  input: Products,
  output: pageOutput({ rows: 'items', total: 'totalItems' }),
  sizes: SIZES,
  probe: (): z.infer<typeof Products> => ({ tamanho_pagina: 10, status: 'ATIVO' }),
  request: (input) =>
    get('/v1/produtos', {
      pagina: input.pagina,
      tamanho_pagina: input.tamanho_pagina,
      status: input.status,
    }),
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
