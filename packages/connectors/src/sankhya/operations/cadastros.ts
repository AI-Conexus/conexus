import type { OperationId } from '@conexus/connector-sdk'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { DayAndTime, defineRoute, FirstPage, firstCode, Page } from './route.ts'

export const empresas = defineRoute({
  id: 'empresas',
  subject: 'cadastros',
  summary: {
    'pt-BR':
      'Lista as empresas do Sankhya (código e nome), uma página por chamada; a página começa em 0.',
    en: 'Lists the Sankhya companies (code and name), one page per call; the page starts at 0.',
  },
  label: { 'pt-BR': 'Empresas', en: 'Companies' },
  input: FirstPage,
  rowsAt: 'empresas',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/empresas', input),
})

/** The probe of a read that needs a company: the first one `empresas` read, on the route's first page. */
export function companyProbe(page: 0 | 1) {
  return (earlier: ReadonlyMap<OperationId, unknown>) => {
    const codigoEmpresa = firstCode(earlier, empresas.id, 'codigoEmpresa')
    return codigoEmpresa === undefined ? null : { codigoEmpresa, page }
  }
}

export const clientes = defineRoute({
  id: 'clientes',
  subject: 'cadastros',
  summary: {
    'pt-BR':
      'Lista os clientes do Sankhya (documento, nome, endereço e os campos AD_ da empresa), uma página por chamada, em ordem de código; a página começa em 0. Não filtra por nome nem por documento, só por página e data de alteração: para achar por nome, documento ou código, use `buscarParceiros`.',
    en: "Lists the Sankhya customers (document, name, address and the company's AD_ fields), one page per call, ordered by code; the page starts at 0. It does not filter by name or document, only by page and change date: to find by name, document or code, use `buscarParceiros`.",
  },
  label: { 'pt-BR': 'Clientes', en: 'Customers' },
  input: z.strictObject({ page: Page(0), dataHoraAlteracao: DayAndTime.optional() }),
  rowsAt: 'clientes',
  probe: () => ({ page: 0 }),
  request: (input) =>
    get('/v1/parceiros/clientes', { ...input, sort_by: 'codigoCliente', sort_order: 'ASC' }),
})

export const vendedores = defineRoute({
  id: 'vendedores',
  subject: 'cadastros',
  summary: {
    'pt-BR':
      'Lista os vendedores (nome, gerente, comissões); a página começa em 0. `modifiedSince` traz só o que mudou depois de uma data.',
    en: 'Lists the salespeople (name, manager, commissions); the page starts at 0. `modifiedSince` brings only what changed after a date.',
  },
  label: { 'pt-BR': 'Vendedores', en: 'Salespeople' },
  input: z.strictObject({ page: Page(0), modifiedSince: DayAndTime.optional() }),
  rowsAt: 'vendedores',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/vendedores', input),
})

export const tiposOperacao = defineRoute({
  id: 'tiposOperacao',
  subject: 'cadastros',
  summary: {
    'pt-BR':
      'Lista os tipos de operação (TOP: código, nome, tipo de movimento); a página começa em 0. `tipoMovimento` filtra por um tipo.',
    en: 'Lists the operation types (TOP: code, name, movement type); the page starts at 0. `tipoMovimento` filters by one type.',
  },
  label: { 'pt-BR': 'Tipos de operação', en: 'Operation types' },
  input: z.strictObject({ page: Page(0), tipoMovimento: z.number().int().optional() }),
  rowsAt: 'data',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/tipos-operacao', input),
})

export const naturezas = defineRoute({
  id: 'naturezas',
  subject: 'cadastros',
  summary: {
    'pt-BR': 'Lista as naturezas financeiras (código, nome, natureza pai); a página começa em 0.',
    en: 'Lists the financial categories (code, name, parent category); the page starts at 0.',
  },
  label: { 'pt-BR': 'Naturezas', en: 'Financial categories' },
  input: FirstPage,
  rowsAt: 'data',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/naturezas', input),
})

export const centrosResultado = defineRoute({
  id: 'centrosResultado',
  subject: 'cadastros',
  summary: {
    'pt-BR': 'Lista os centros de resultado (código, nome, centro pai); a página começa em 0.',
    en: 'Lists the profit centers (code, name, parent center); the page starts at 0.',
  },
  label: { 'pt-BR': 'Centros de resultado', en: 'Profit centers' },
  input: FirstPage,
  rowsAt: 'data',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/centros-resultado', input),
})
