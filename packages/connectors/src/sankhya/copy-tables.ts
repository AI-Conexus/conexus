import type { TreatedColumn, TreatedTest } from '@conexus/connector-sdk'
import { defineTables, TableName, TreatedTestId } from '@conexus/connector-sdk'
import { ORDER_OF_A_LINKED_NOTE } from './copy-children.ts'
import { contarLinhas } from './copy-count.ts'
import { contarMeses, descobrirTabelas, lerTabela, maiorAlteracao } from './copy-reads.ts'
import { ACCOUNTING_TABLES } from './copy-tables-accounting.ts'
import type { Row } from './copy-tables-fiscal.ts'
import { changed, FISCAL_TABLES, FULL, listed, WHOLE_READ } from './copy-tables-fiscal.ts'
import { REGISTRY_TABLES } from './copy-tables-registries.ts'
import { REMOVAL_TABLES } from './copy-tables-removals.ts'

/** The columns a TABLE source declares nothing of: the dictionary gives them, less the ones the copy leaves out. */
const ALL = { kind: 'DISCOVERED', exclude: [] } as const

function kept(...columns: readonly string[]): readonly TreatedColumn[] {
  return columns.map((column) => ({ column, as: column, cast: 'KEEP' }))
}

/** A relation is a warning: copies are incremental and independent, and a note can leave before its items. */
function relation(id: string, column: string, table: string): TreatedTest {
  return {
    id: TreatedTestId.parse(id),
    level: 'WARN',
    kind: 'RELATIONSHIP',
    column,
    to: { table: TableName.parse(table), column },
  }
}

function declared(rows: readonly Row[]) {
  return rows.map(({ table, exclude, ...row }) => ({
    ...row,
    source: { kind: 'TABLE', table } as const,
    history: false,
    columns: exclude === undefined ? ALL : ({ kind: 'DISCOVERED', exclude } as const),
  }))
}

const CORE_TABLES: readonly Row[] = [
  {
    name: 'notas',
    label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
    description: {
      'pt-BR':
        'Cabeçalho de toda nota e pedido do Sankhya: venda, compra, devolução e transferência. O tipo de cada uma vem em TIPMOV.',
      en: 'Header of every Sankhya invoice and order: sale, purchase, return and transfer. The type of each one is in TIPMOV.',
    },
    group: 'vendas',
    table: 'TGFCAB',
    key: ['NUNOTA'],
    mode: changed('DTALTER', false),
    deletes: listed('notas_excluidas', ['NUNOTA']),
    childOf: ORDER_OF_A_LINKED_NOTE,
    treated: {
      description: {
        'pt-BR': 'Notas e pedidos (TGFCAB), limpos: uma linha por nota, com os tipos de negócio.',
        en: 'Invoices and orders (TGFCAB), cleaned: one row per invoice, with the business types.',
      },
      columns: [
        ...kept('nunota', 'numnota', 'codemp', 'codtipoper', 'tipmov', 'statusnota'),
        { column: 'dtneg', as: 'dtneg', cast: 'DATE' },
        ...kept('codparc', 'codvend', 'vlrnota', 'dtalter'),
      ],
      tests: [relation('parceiro_existe', 'codparc', 'parceiros')],
    },
  },
  {
    name: 'notas_itens',
    label: { 'pt-BR': 'Itens das notas', en: 'Invoice items' },
    description: {
      'pt-BR': 'Cada item de cada nota e pedido: o produto, a quantidade e o valor.',
      en: 'Each item of each invoice and order: the product, the quantity and the amount.',
    },
    group: 'vendas',
    table: 'TGFITE',
    key: ['NUNOTA', 'SEQUENCIA'],
    mode: changed('DTALTER', false),
    deletes: listed('notas_itens_excluidos', ['NUNOTA', 'SEQUENCIA']),
    childOf: ORDER_OF_A_LINKED_NOTE,
    treated: {
      description: {
        'pt-BR': 'Itens das notas (TGFITE), limpos: uma linha por item de nota.',
        en: 'Invoice items (TGFITE), cleaned: one row per invoice item.',
      },
      columns: kept(
        'nunota',
        'sequencia',
        'codprod',
        'qtdneg',
        'vlrunit',
        'vlrtot',
        'codvol',
        'dtalter',
      ),
      tests: [
        relation('nota_existe', 'nunota', 'notas'),
        relation('produto_existe', 'codprod', 'produtos'),
      ],
    },
  },
  {
    name: 'financeiro',
    label: {
      'pt-BR': 'Financeiro (a pagar e a receber)',
      en: 'Financials (payables and receivables)',
    },
    description: {
      'pt-BR': 'Cada título a pagar e a receber, com o vencimento, o valor e a baixa.',
      en: 'Each payable and receivable, with the due date, the amount and the settlement.',
    },
    group: 'financeiro',
    table: 'TGFFIN',
    key: ['NUFIN'],
    mode: changed('DTALTER', false),
    deletes: listed('financeiro_excluido', ['NUFIN']),
  },
  {
    name: 'notas_origens',
    label: { 'pt-BR': 'Origem das notas', en: 'Invoice origins' },
    description: {
      'pt-BR':
        'De que nota ou pedido cada item veio: o pedido de uma nota, a nota de uma devolução.',
      en: 'Which invoice or order each item came from: the order behind an invoice, the invoice behind a return.',
    },
    group: 'vendas',
    table: 'TGFVAR',
    key: ['NUNOTA', 'SEQUENCIA', 'NUNOTAORIG', 'SEQUENCIAORIG'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  ...REMOVAL_TABLES,
  {
    name: 'precos',
    label: { 'pt-BR': 'Preços por produto', en: 'Prices by product' },
    description: {
      'pt-BR': 'O preço de cada produto em cada tabela de preço, por local e controle.',
      en: 'The price of each product in each price table, by location and control.',
    },
    group: 'precos',
    table: 'TGFEXC',
    key: ['NUTAB', 'CODPROD', 'CODLOCAL', 'CONTROLE'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'parceiros',
    label: {
      'pt-BR': 'Parceiros (clientes e fornecedores)',
      en: 'Partners (customers and suppliers)',
    },
    description: {
      'pt-BR':
        'Todo cliente, fornecedor e transportadora da empresa, com o documento e o endereço.',
      en: 'Every customer, supplier and carrier of the company, with the document and the address.',
    },
    group: 'cadastros',
    table: 'TGFPAR',
    key: ['CODPARC'],
    mode: changed('DTALTER', true),
    deletes: WHOLE_READ,
    treated: {
      description: {
        'pt-BR': 'Parceiros (TGFPAR), limpos: uma linha por parceiro.',
        en: 'Partners (TGFPAR), cleaned: one row per partner.',
      },
      columns: kept(
        'codparc',
        'nomeparc',
        'razaosocial',
        'cgc_cpf',
        'tippessoa',
        'ativo',
        'cliente',
        'fornecedor',
        'dtalter',
      ),
    },
  },
  {
    name: 'produtos',
    label: { 'pt-BR': 'Produtos', en: 'Products' },
    description: {
      'pt-BR': 'Cada produto e serviço, com o grupo, a unidade e a marca.',
      en: 'Each product and service, with the group, the unit and the brand.',
    },
    group: 'produtos',
    table: 'TGFPRO',
    key: ['CODPROD'],
    mode: changed('DTALTER', true),
    deletes: WHOLE_READ,
    exclude: ['IMAGEM'],
    treated: {
      description: {
        'pt-BR': 'Produtos (TGFPRO), limpos: uma linha por produto ou serviço.',
        en: 'Products (TGFPRO), cleaned: one row per product or service.',
      },
      columns: kept(
        'codprod',
        'descrprod',
        'referencia',
        'codgrupoprod',
        'codvol',
        'marca',
        'ativo',
        'dtalter',
      ),
    },
  },
  {
    name: 'vendedores',
    label: { 'pt-BR': 'Vendedores e compradores', en: 'Salespeople and buyers' },
    description: {
      'pt-BR': 'Cada vendedor e comprador da empresa.',
      en: 'Each salesperson and buyer of the company.',
    },
    group: 'cadastros',
    table: 'TGFVEN',
    key: ['CODVEND'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'estoque',
    label: { 'pt-BR': 'Estoque por local', en: 'Stock by location' },
    description: {
      'pt-BR': 'O saldo de cada produto por empresa, local, controle e parceiro.',
      en: 'The balance of each product by company, location, control and partner.',
    },
    group: 'estoque',
    table: 'TGFEST',
    key: ['CODEMP', 'CODPROD', 'CODLOCAL', 'CONTROLE', 'CODPARC', 'TIPO'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  {
    name: 'precos_tabelas',
    label: { 'pt-BR': 'Tabelas de preço', en: 'Price tables' },
    description: {
      'pt-BR': 'As tabelas de preço e a vigência de cada uma.',
      en: 'The price tables and the validity period of each.',
    },
    group: 'precos',
    table: 'TGFTAB',
    key: ['NUTAB'],
    mode: FULL,
    deletes: WHOLE_READ,
  },
  ...REGISTRY_TABLES,
]

/** The most rows the gateway answers in one call, measured (0080). */
const GATEWAY_ROWS = 5000
/** The most columns Oracle allows a table, so a dictionary of this many tables fits in one answer. */
const ORACLE_COLUMNS_MAX = 1000

export const sankhyaTables = defineTables({
  declared: declared([...CORE_TABLES, ...FISCAL_TABLES, ...ACCOUNTING_TABLES]),
  discover: { operation: descobrirTabelas, tables: GATEWAY_ROWS / ORACLE_COLUMNS_MAX },
  months: contarMeses,
  ceiling: maiorAlteracao,
  readTable: {
    operation: lerTabela,
    page: { rows: GATEWAY_ROWS, bytes: 1_048_576 },
    // Oracle takes at most 1,000 expressions in one `IN` list (ORA-01795).
    keys: 1000,
    count: contarLinhas,
  },
})
