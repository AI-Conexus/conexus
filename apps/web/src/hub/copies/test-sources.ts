import { ConnectorEntry } from '@conexus/contracts'

const LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28"/></svg>'
/** The catalog the connections list carries, which names each connector on the screens. */
export const CATALOG = [
  {
    id: 'sankhya',
    name: 'Sankhya',
    category: { id: 'erp', label: { 'pt-BR': 'ERP', en: 'Business system' } },
    database: null,
    auth: 'client_credentials',
    lake: null,
  },
  {
    id: 'mercado-livre',
    name: 'Mercado Livre',
    category: { id: 'online-sales', label: { 'pt-BR': 'Marketplace', en: 'Online marketplace' } },
    database: null,
    auth: 'oauth2_code',
    lake: 'EXCLUSIVE_CREDENTIAL',
  },
  {
    id: 'hubspot',
    name: 'HubSpot',
    category: { id: 'crm', label: { 'pt-BR': 'CRM', en: 'Sales CRM' } },
    database: null,
    auth: 'oauth2_code',
    lake: 'EXCLUSIVE_CREDENTIAL',
  },
].map((one) =>
  ConnectorEntry.parse({
    ...one,
    tables: [],
    available: true,
    lakeUnavailable: one.lake,
    version: '1.0.0',
    summary: { 'pt-BR': 'Resumo.', en: 'Summary.' },
    logo: LOGO,
    subjects: [],
    fields: [],
  }),
)
