import { get } from '@conexus/connector-sdk'
import { defineRoute, FirstPage } from './route.ts'

export const produtos = defineRoute({
  id: 'produtos',
  subject: 'produtos',
  summary: {
    'pt-BR':
      'Lista os produtos do Sankhya (código, nome, grupo, marca, NCM), uma página por chamada; a página começa em 0. Não filtra por nome, código nem grupo, só por página: para achar por nome, referência, código ou grupo, use `buscarProdutos`.',
    en: 'Lists the Sankhya products (code, name, group, brand, NCM), one page per call; the page starts at 0. It does not filter by name, code or group, only by page: to find by name, reference, code or group, use `buscarProdutos`.',
  },
  label: { 'pt-BR': 'Produtos', en: 'Products' },
  input: FirstPage,
  rowsAt: 'produtos',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/produtos', input),
})

export const gruposProduto = defineRoute({
  id: 'gruposProduto',
  subject: 'produtos',
  summary: {
    'pt-BR': 'Lista os grupos de produto (código, nome, grupo pai); a página começa em 0.',
    en: 'Lists the product groups (code, name, parent group); the page starts at 0.',
  },
  label: { 'pt-BR': 'Grupos de produto', en: 'Product groups' },
  input: FirstPage,
  rowsAt: 'grupos',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/grupos-produto', input),
})
