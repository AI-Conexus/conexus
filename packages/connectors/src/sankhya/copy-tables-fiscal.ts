import type {
  LocalizedText,
  TableChildOf,
  TableDeletes,
  TreatedTable,
} from '@conexus/connector-sdk'
import type { z } from 'zod'

export function changed(column: string, registry: boolean) {
  return { kind: 'CHANGED', column, registry } as const
}

export function window(column: string, reread: number) {
  return { kind: 'WINDOW', column, step: 'MONTH', reread } as const
}

export const FULL = { kind: 'FULL' } as const

export const WHOLE_READ = { kind: 'WHOLE_READ' } as const

export const REREAD = { kind: 'REREAD' } as const

/** A table that loses rows by a list: the list's name, and its columns holding the table's key. */
export function listed(list: string, key: readonly string[]) {
  return { kind: 'LISTED', list, key } as const
}

export type Row = Readonly<{
  name: string
  label: LocalizedText
  description: LocalizedText
  group: string
  table: string
  key: readonly string[]
  mode: ReturnType<typeof changed> | ReturnType<typeof window> | typeof FULL
  childOf?: TableChildOf
  exclude?: readonly string[]
  meanings?: Readonly<Record<string, 'NFE_XML'>>
  treated?: TreatedTable
  deletes: z.input<typeof TableDeletes>
}>

const EFD_KEY = ['CODEMP', 'DTREF', 'REGNIV1'] as const
const EFDC_KEY = [...EFD_KEY, 'CODEMPESTAB'] as const

function efd(
  name: string,
  table: string,
  register: string,
  what: LocalizedText,
  key: readonly string[],
): Row {
  const book = name.startsWith('efd_fiscal')
    ? { 'pt-BR': 'EFD Fiscal', en: 'EFD Fiscal' }
    : { 'pt-BR': 'EFD Contribuições', en: 'EFD Contributions' }
  return {
    name,
    label: {
      'pt-BR': `${book['pt-BR']}: ${what['pt-BR']} (${register})`,
      en: `${book.en}: ${what.en} (${register})`,
    },
    description: {
      'pt-BR': `O registro ${register} da ${book['pt-BR']} que o Sankhya gerou, por empresa e mês de referência.`,
      en: `Record ${register} of the ${book.en} that Sankhya generated, by company and reference month.`,
    },
    group: 'fiscal',
    table,
    key,
    mode: FULL,
    deletes: WHOLE_READ,
  }
}

/** The fiscal tables (P2's keys; the EFD registers whole). */
export const FISCAL_TABLES: readonly Row[] = [
  {
    name: 'notas_impostos',
    label: { 'pt-BR': 'Impostos das notas', en: 'Invoice taxes' },
    description: {
      'pt-BR': 'Cada imposto de cada item das notas: a base, a alíquota e o valor.',
      en: 'Each tax of each invoice item: the base, the rate and the amount.',
    },
    group: 'fiscal',
    table: 'TGFDIN',
    key: ['NUNOTA', 'SEQUENCIA', 'CODIMP', 'CODINC'],
    mode: changed('DHALTER', false),
    deletes: WHOLE_READ,
  },
  {
    name: 'efd_st_media_diaria',
    label: { 'pt-BR': 'EFD: média diária do ICMS-ST', en: 'EFD: daily average of ICMS-ST' },
    description: {
      'pt-BR':
        'A média diária do ICMS-ST por produto que o Sankhya apura, por empresa e mês de referência.',
      en: 'The daily average of ICMS-ST by product that Sankhya calculates, by company and reference month.',
    },
    group: 'fiscal',
    table: 'TGFEFDVMRSTDIA',
    key: ['CODEMP', 'DTREF', 'CODPROD', 'TIPIMPOSTO', 'TIPMEDIA', 'DTMOV'],
    mode: window('DTREF', 2),
    deletes: REREAD,
  },
  {
    name: 'estoque_contagens',
    label: { 'pt-BR': 'Contagens de estoque (inventário)', en: 'Stock counts (inventory)' },
    description: {
      'pt-BR': 'Cada contagem de inventário: o produto, o local e a quantidade contada.',
      en: 'Each inventory count: the product, the location and the counted quantity.',
    },
    group: 'fiscal',
    table: 'TGFCTE',
    key: [
      'DTCONTAGEM',
      'CODEMP',
      'CODLOCAL',
      'CODPROD',
      'CONTROLE',
      'CODVOL',
      'CODPARC',
      'TIPO',
      'SEQUENCIA',
    ],
    mode: window('DTCONTAGEM', 2),
    deletes: REREAD,
  },
  {
    name: 'livros_fiscais',
    label: { 'pt-BR': 'Livro fiscal (ICMS e IPI)', en: 'Tax book (ICMS and IPI)' },
    description: {
      'pt-BR': 'O livro fiscal de entradas e saídas, com o ICMS e o IPI de cada nota.',
      en: 'The tax book of inbound and outbound entries, with the ICMS and IPI of each invoice.',
    },
    group: 'fiscal',
    table: 'TGFLIV',
    key: ['NUNOTA', 'ORIGEM', 'SEQUENCIA', 'CODEMP'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'notas_nfe',
    label: { 'pt-BR': 'Dados da NF-e', en: 'NF-e data' },
    description: {
      'pt-BR':
        'O XML de cada NF-e e os dos eventos dela: a autorização, o cancelamento e a carta de correção.',
      en: 'The XML of each NF-e and of its events: authorization, cancellation and correction letter.',
    },
    group: 'fiscal',
    table: 'TGFNFE',
    key: ['NUNOTA'],
    mode: FULL,
    deletes: WHOLE_READ,
    meanings: { XML: 'NFE_XML' },
  },
  {
    name: 'aliquotas_icms',
    label: { 'pt-BR': 'Alíquotas de ICMS', en: 'ICMS rates' },
    description: {
      'pt-BR':
        'A alíquota de ICMS de cada estado de origem para cada estado de destino, com as restrições e a vigência.',
      en: 'The ICMS rate from each origin state to each destination state, with the restrictions and the validity period.',
    },
    group: 'fiscal',
    table: 'TGFICM',
    key: [
      'UFORIG',
      'UFDEST',
      'TIPRESTRICAO',
      'CODRESTRICAO',
      'TIPRESTRICAO2',
      'CODRESTRICAO2',
      'SEQUENCIA',
    ],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'aliquotas_ipi',
    label: { 'pt-BR': 'Alíquotas de IPI', en: 'IPI rates' },
    description: {
      'pt-BR': 'Cada alíquota de IPI que os produtos usam.',
      en: 'Each IPI rate the products use.',
    },
    group: 'fiscal',
    table: 'TGFIPI',
    key: ['CODIPI'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'cfops',
    label: { 'pt-BR': 'CFOP (código fiscal de operação)', en: 'CFOP (tax operation code)' },
    description: {
      'pt-BR': 'Cada código fiscal de operação e prestação que as notas usam.',
      en: 'Each tax code for operations and services that the invoices use.',
    },
    group: 'fiscal',
    table: 'TGFCFO',
    key: ['CODCFO'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'apuracao_ajustes',
    label: { 'pt-BR': 'Ajustes da apuração', en: 'Tax assessment adjustments' },
    description: {
      'pt-BR': 'Cada ajuste da apuração de impostos, por empresa, mês de referência e estado.',
      en: 'Each adjustment of the tax assessment, by company, reference month and state.',
    },
    group: 'fiscal',
    table: 'TGFAJA',
    key: ['NUAJA'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'estoque_contagens_serie',
    label: { 'pt-BR': 'Contagens de estoque por série', en: 'Stock counts by serial number' },
    description: {
      'pt-BR': 'Cada contagem de estoque de um produto por número de série, local e data.',
      en: 'Each stock count of a product by serial number, location and date.',
    },
    group: 'fiscal',
    table: 'TGFCTS',
    key: ['DTCONTAGEM', 'TIPCONTAGEM', 'CODPROD', 'SERIE', 'CODEMP', 'CODLOCAL'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  efd(
    'efd_fiscal_participantes',
    'TGFEFDF0150',
    '0150',
    { 'pt-BR': 'participantes', en: 'participants' },
    [...EFD_KEY, 'CODPARC'],
  ),
  efd('efd_fiscal_produtos', 'TGFEFDF0200', '0200', { 'pt-BR': 'produtos', en: 'products' }, [
    ...EFD_KEY,
    'CODPROD',
    'COD_ITEM',
  ]),
  efd('efd_fiscal_documentos', 'TGFEFDFC100', 'C100', { 'pt-BR': 'documentos', en: 'documents' }, [
    ...EFD_KEY,
    'CHAVE',
  ]),
  efd(
    'efd_fiscal_documentos_itens',
    'TGFEFDFC170',
    'C170',
    { 'pt-BR': 'itens dos documentos', en: 'document items' },
    [...EFD_KEY, 'CHAVE', 'SEQUENCIA'],
  ),
  efd(
    'efd_fiscal_st_entradas',
    'TGFEFDFC180',
    'C180',
    { 'pt-BR': 'ICMS-ST das entradas', en: 'ICMS-ST on inbound' },
    [...EFD_KEY, 'REGISTRO', 'CHAVE', 'SEQC170'],
  ),
  efd(
    'efd_fiscal_st_saidas',
    'TGFEFDFC185',
    'C185',
    { 'pt-BR': 'ICMS-ST das saídas', en: 'ICMS-ST on outbound' },
    [...EFD_KEY, 'CHAVE', 'SEQUENCIA'],
  ),
  efd(
    'efd_fiscal_documentos_resumo',
    'TGFEFDFC190',
    'C190',
    { 'pt-BR': 'resumo dos documentos', en: 'document summary' },
    [...EFD_KEY, 'CHAVE', 'SEQUENCIA'],
  ),
  efd('efd_fiscal_inventario', 'TGFEFDFH010', 'H010', { 'pt-BR': 'inventário', en: 'inventory' }, [
    ...EFD_KEY,
    'DT_INV',
    'SEQUENCIA',
  ]),
  efd(
    'efd_fiscal_inventario_st',
    'TGFEFDFH030',
    'H030',
    { 'pt-BR': 'ICMS-ST do inventário', en: 'ICMS-ST on inventory' },
    [...EFD_KEY, 'DT_INV', 'SEQH010', 'SEQUENCIA'],
  ),
  efd(
    'efd_contrib_participantes',
    'TGFEFDC0150',
    '0150',
    { 'pt-BR': 'participantes', en: 'participants' },
    [...EFDC_KEY, 'CODPARC'],
  ),
  efd('efd_contrib_produtos', 'TGFEFDC0200', '0200', { 'pt-BR': 'produtos', en: 'products' }, [
    ...EFDC_KEY,
    'CODPROD',
    'COD_ITEM',
  ]),
  efd('efd_contrib_documentos', 'TGFEFDCC100', 'C100', { 'pt-BR': 'documentos', en: 'documents' }, [
    ...EFDC_KEY,
    'CHAVE',
  ]),
  efd(
    'efd_contrib_documentos_itens',
    'TGFEFDCC170',
    'C170',
    { 'pt-BR': 'itens dos documentos', en: 'document items' },
    [...EFDC_KEY, 'CHAVE', 'SEQUENCIA'],
  ),
]
