import type { ConnectorEntry } from '@conexus/contracts'

/** The Sankhya's subjects as the catalog serves them: the door's read is the free query. */
export const SANKHYA_SUBJECTS: ConnectorEntry['subjects'] = [
  {
    id: 'porta',
    label: { 'pt-BR': 'Porta de leitura', en: 'Read door' },
    operations: [
      {
        id: 'consultar',
        label: { 'pt-BR': 'Consulta', en: 'Query' },
        summary: {
          'pt-BR': 'Roda uma consulta SQL de leitura no Sankhya.',
          en: 'Runs a read-only SQL query on Sankhya.',
        },
        effect: 'READ',
        door: true,
      },
      {
        id: 'carregar',
        label: { 'pt-BR': 'Leitura genérica', en: 'Generic read' },
        summary: {
          'pt-BR': 'Carrega registros de uma tabela do Sankhya.',
          en: 'Loads records of a Sankhya table.',
        },
        effect: 'READ',
        door: true,
      },
    ],
  },
  {
    id: 'vendas',
    label: { 'pt-BR': 'Vendas', en: 'Sales' },
    operations: [
      {
        id: 'pedidos',
        label: { 'pt-BR': 'Pedidos', en: 'Orders' },
        summary: { 'pt-BR': 'Os pedidos de venda.', en: 'The sales orders.' },
        effect: 'READ',
        door: false,
      },
      {
        id: 'lancarPedido',
        label: { 'pt-BR': 'Lançar pedido', en: 'Place order' },
        summary: { 'pt-BR': 'Lança um pedido de venda.', en: 'Places a sales order.' },
        effect: 'WRITE',
        door: false,
      },
      {
        id: 'cancelarPedido',
        label: { 'pt-BR': 'Cancelar pedido', en: 'Cancel order' },
        summary: { 'pt-BR': 'Cancela um pedido.', en: 'Cancels an order.' },
        effect: 'DESTROY',
        door: false,
      },
    ],
  },
  {
    id: 'financeiro',
    label: { 'pt-BR': 'Financeiro', en: 'Finance' },
    operations: [
      {
        id: 'contasAReceber',
        label: { 'pt-BR': 'Contas a receber', en: 'Accounts receivable' },
        summary: { 'pt-BR': 'Os títulos a receber.', en: 'The receivables.' },
        effect: 'READ',
        door: false,
      },
    ],
  },
]

/** The Sankhya's catalog entry with those subjects, for a screen that chooses among them. */
export const KIT_SANKHYA: ConnectorEntry = {
  id: 'sankhya',
  name: 'Sankhya',
  version: '1.0.0',
  category: { id: 'erp', label: { 'pt-BR': 'ERP', en: 'Business system' } },
  summary: {
    'pt-BR': 'O sistema de gestão da empresa.',
    en: 'The management system of the company.',
  },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28" rx="6" fill="#66CB66"/></svg>',
  database: null,
  auth: 'client_credentials',
  tables: [],
  available: true,
  lakeUnavailable: null,
  subjects: SANKHYA_SUBJECTS,
  fields: [],
}
