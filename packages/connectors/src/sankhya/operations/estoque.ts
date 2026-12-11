import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { Code, defineRoute, FirstPage } from './route.ts'

export const estoque = defineRoute({
  id: 'estoque',
  subject: 'estoque',
  summary: {
    'pt-BR':
      'Lista o saldo de estoque por produto, empresa e local (até 50 por página); a página começa em 0. Só traz produto que já teve movimento.',
    en: 'Lists the stock balance by product, company and location (up to 50 per page); the page starts at 0. It only brings products that have had a movement.',
  },
  label: { 'pt-BR': 'Estoque por produto', en: 'Stock by product' },
  input: FirstPage,
  rowsAt: 'estoque',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/estoque/produtos', input),
})

export const estoqueDoProduto = defineRoute({
  id: 'estoqueDoProduto',
  subject: 'estoque',
  summary: {
    'pt-BR':
      'Lê o saldo de estoque de um produto, por empresa, local e controle. Leia antes de lançar um pedido: o local de cada item vem daqui. Sem linha, o produto não tem estoque lido.',
    en: 'Reads the stock balance of a product, by company, location and control. Read it before placing an order: the location of each item comes from here. With no row, the product has no stock read.',
  },
  label: { 'pt-BR': 'Estoque de um produto', en: 'Stock of a product' },
  input: z.strictObject({ codigoProduto: Code.positive() }),
  rowsAt: 'estoque',
  probe: () => ({ codigoProduto: 11 }),
  request: ({ codigoProduto }) => get(`/v1/estoque/produtos/${codigoProduto}`),
})

export const locaisEstoque = defineRoute({
  id: 'locaisEstoque',
  subject: 'estoque',
  summary: {
    'pt-BR': 'Lista os locais de estoque (código, descrição, local pai); a página começa em 0.',
    en: 'Lists the stock locations (code, description, parent location); the page starts at 0.',
  },
  label: { 'pt-BR': 'Locais de estoque', en: 'Stock locations' },
  input: FirstPage,
  rowsAt: 'locais',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/estoque/locais', input),
})
