import type { Row } from './copy-tables-fiscal.ts'
import { FULL } from './copy-tables-fiscal.ts'

/** The registries an invoice points at, and the product costs. */
export const REGISTRY_TABLES: readonly Row[] = [
  {
    name: 'tipos_operacao',
    label: { 'pt-BR': 'Tipos de operação (TOP)', en: 'Operation types (TOP)' },
    description: {
      'pt-BR':
        'Cada tipo de operação e cada versão dele: o que faz de uma nota uma venda, uma compra ou uma devolução.',
      en: 'Each operation type and each version of it: what makes an invoice a sale, a purchase or a return.',
    },
    group: 'cadastros',
    table: 'TGFTOP',
    key: ['CODTIPOPER', 'DHALTER'],
    mode: FULL,
  },
  {
    name: 'tipos_negociacao',
    label: { 'pt-BR': 'Tipos de negociação', en: 'Negotiation types' },
    description: {
      'pt-BR': 'Cada forma de negociação e cada versão dela: à vista, a prazo e as parcelas.',
      en: 'Each way of negotiating and each version of it: cash, on credit and the installments.',
    },
    group: 'cadastros',
    table: 'TGFTPV',
    key: ['CODTIPVENDA', 'DHALTER'],
    mode: FULL,
  },
  {
    name: 'produtos_grupos',
    label: { 'pt-BR': 'Grupos de produtos', en: 'Product groups' },
    description: {
      'pt-BR': 'Os grupos em que os produtos se organizam.',
      en: 'The groups products are organized into.',
    },
    group: 'produtos',
    table: 'TGFGRU',
    key: ['CODGRUPOPROD'],
    mode: FULL,
    exclude: ['IMAGEM'],
  },
  {
    name: 'empresas',
    label: { 'pt-BR': 'Empresas', en: 'Companies' },
    description: {
      'pt-BR': 'Cada empresa e filial do Sankhya.',
      en: 'Each company and branch in Sankhya.',
    },
    group: 'cadastros',
    table: 'TSIEMP',
    key: ['CODEMP'],
    mode: FULL,
    exclude: ['LOGOMARCA'],
  },
  {
    name: 'centros_resultado',
    label: { 'pt-BR': 'Centros de resultado', en: 'Profit centers' },
    description: {
      'pt-BR': 'Os centros de resultado a que as notas e os títulos se atribuem.',
      en: 'The profit centers that invoices and bills are assigned to.',
    },
    group: 'cadastros',
    table: 'TSICUS',
    key: ['CODCENCUS'],
    mode: FULL,
  },
  {
    name: 'naturezas',
    label: { 'pt-BR': 'Naturezas financeiras', en: 'Financial categories' },
    description: {
      'pt-BR': 'As naturezas em que o financeiro se classifica.',
      en: 'The categories the financials are classified in.',
    },
    group: 'cadastros',
    table: 'TGFNAT',
    key: ['CODNAT'],
    mode: FULL,
  },
  {
    name: 'locais_estoque',
    label: { 'pt-BR': 'Locais de estoque', en: 'Stock locations' },
    description: {
      'pt-BR': 'Os locais onde o estoque fica.',
      en: 'The places where stock is kept.',
    },
    group: 'estoque',
    table: 'TGFLOC',
    key: ['CODLOCAL'],
    mode: FULL,
  },
  {
    name: 'unidades',
    label: { 'pt-BR': 'Unidades', en: 'Units' },
    description: {
      'pt-BR': 'As unidades em que os produtos se medem.',
      en: 'The units products are measured in.',
    },
    group: 'produtos',
    table: 'TGFVOL',
    key: ['CODVOL'],
    mode: FULL,
  },
  {
    name: 'cidades',
    label: { 'pt-BR': 'Cidades', en: 'Cities' },
    description: { 'pt-BR': 'As cidades dos endereços.', en: 'The cities of the addresses.' },
    group: 'cadastros',
    table: 'TSICID',
    key: ['CODCID'],
    mode: FULL,
  },
  {
    name: 'estados',
    label: { 'pt-BR': 'Estados (UF)', en: 'States (UF)' },
    description: { 'pt-BR': 'Os estados dos endereços.', en: 'The states of the addresses.' },
    group: 'cadastros',
    table: 'TSIUFS',
    key: ['CODUF'],
    mode: FULL,
  },
  {
    name: 'custos',
    label: { 'pt-BR': 'Custos dos produtos', en: 'Product costs' },
    description: {
      'pt-BR':
        'O custo de cada produto por empresa, local e controle, a cada nota que o atualizou (DTATUAL).',
      en: 'The cost of each product by company, location and control, at each invoice that updated it (DTATUAL).',
    },
    group: 'produtos',
    table: 'TGFCUS',
    key: ['CODPROD', 'CODEMP', 'DTATUAL', 'CODLOCAL', 'CONTROLE', 'NUNOTA', 'SEQUENCIA'],
    mode: FULL,
  },
]
