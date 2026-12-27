import type { Connection as ConnectionOf } from '@conexus/contracts'
import { Connection, ConnectorEntry, TestResult } from '@conexus/contracts'
import { ANA } from '../../../platform/fixtures.ts'
import { SANKHYA_SUBJECTS } from '../../../platform/test-kit.ts'

const KEYS_GUIDE = 'https://developer.example.test/chaves'

/** The Sankhya as the catalog describes it: a logo and each field with its help. */
export const SANKHYA = ConnectorEntry.parse({
  id: 'sankhya',
  name: 'Sankhya',
  version: '1.0.0',
  category: { id: 'erp', label: { 'pt-BR': 'ERP', en: 'Business system' } },
  summary: {
    'pt-BR': 'O sistema de gestão da empresa: pedidos, estoque, financeiro e cadastros.',
    en: 'The management system of the company: orders, inventory, finance and master data.',
  },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28" rx="6" fill="#66CB66"/></svg>',
  database: null,
  auth: 'client_credentials',
  tables: [],
  available: true,
  lakeUnavailable: null,
  subjects: SANKHYA_SUBJECTS,
  fields: [
    {
      name: 'clientId',
      label: { 'pt-BR': 'Client ID', en: 'Client ID' },
      maxLength: 200,
      help: {
        text: {
          'pt-BR': 'Gerado na Área do Desenvolvedor.',
          en: 'Generated in the Developer Area.',
        },
        url: KEYS_GUIDE,
      },
      visible: true,
    },
    {
      name: 'clientSecret',
      label: { 'pt-BR': 'Client Secret', en: 'Client Secret' },
      maxLength: 200,
      help: {
        text: {
          'pt-BR': 'Gerado na Área do Desenvolvedor.',
          en: 'Generated in the Developer Area.',
        },
        url: KEYS_GUIDE,
      },
      visible: false,
    },
    {
      name: 'xToken',
      label: { 'pt-BR': 'X-Token', en: 'Gateway X-Token' },
      maxLength: 4096,
      help: {
        text: {
          'pt-BR': 'Gerado na tela Configurações Gateway.',
          en: 'Generated on the Gateway Settings screen.',
        },
        url: `${KEYS_GUIDE}/x-token`,
      },
      visible: false,
    },
  ],
})

/** A connector that links by a trip to the provider: no fields, and the logo is the symbol alone. */
export const MERCADO_LIVRE = ConnectorEntry.parse({
  id: 'mercado-livre',
  name: 'Mercado Livre',
  version: '1.0.0',
  category: { id: 'online-sales', label: { 'pt-BR': 'Marketplace', en: 'Online marketplace' } },
  summary: {
    'pt-BR': 'O marketplace da loja: anúncios, vendas, envios e perguntas.',
    en: 'The marketplace of the store: listings, sales, shipments and questions.',
  },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><circle cx="14" cy="14" r="14" fill="#FFE600"/></svg>',
  database: null,
  auth: 'oauth2_code',
  tables: [],
  available: true,
  lakeUnavailable: 'EXCLUSIVE_CREDENTIAL',
  subjects: [],
  fields: [],
})

/** A connector whose login ends on the system's file picker. */
export const GOOGLE_DRIVE = ConnectorEntry.parse({
  id: 'google-drive',
  name: 'Google Drive',
  version: '1.0.0',
  category: { id: 'files', label: { 'pt-BR': 'Arquivos', en: 'Files' } },
  summary: {
    'pt-BR': 'As planilhas que você escolher no Google Drive da empresa, copiadas para o lago.',
    en: "The spreadsheets you choose in the company's Google Drive, copied to the lake.",
  },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><circle cx="14" cy="14" r="14" fill="#1a73e8"/></svg>',
  database: null,
  auth: 'oauth2_code',
  tables: [],
  available: true,
  lakeUnavailable: null,
  filePick: {
    choose: { 'pt-BR': 'Escolher planilhas', en: 'Choose spreadsheets' },
    none: { 'pt-BR': 'Nenhuma planilha escolhida', en: 'No spreadsheet chosen' },
  },
  subjects: [],
  fields: [],
})

let made = 0

/** A connection of the company to the Sankhya, linked by Ana and not yet tested, unless `fields` say otherwise. */
export function connectionOf(fields: Partial<ConnectionOf> = {}): ConnectionOf {
  made += 1
  return Connection.parse({
    id: `00000000-0000-4000-8000-${String(made).padStart(12, '0')}`,
    connector: 'sankhya',
    name: 'Comercial',
    slug: `conexao-${made}`,
    connectorVersion: '1.0.0',
    state: 'NEW',
    linkedBy: { id: ANA.id, name: 'Ana' },
    linkedAt: '2026-10-29T12:00:00.000Z',
    testedAt: null,
    refusedAt: null,
    testedBy: null,
    account: null,
    database: null,
    ...fields,
  })
}

/** What the provider said when it refused. */
export const REFUSAL = {
  status: 403,
  code: 'SEM_ACESSO',
  message: 'Sem acesso à tela',
  body: { detail: '<b>não</b>' },
}

/** Testar's answer when its check read worked. */
export function workingOf(connection: ConnectionOf) {
  return TestResult.parse({
    result: 'WORKING',
    connection: {
      ...connection,
      state: 'ACTIVE',
      testedAt: '2026-10-29T14:02:00.000Z',
      testedBy: connection.linkedBy,
    },
  })
}
