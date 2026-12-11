import { listRead } from './shared.ts'

export const empresas = listRead({
  id: 'empresas',
  object: 'companies',
  subject: 'empresas',
  summary: {
    'pt-BR':
      'Lista as empresas do HubSpot (nome, domínio, setor, cidade, estado, país, telefone, site e datas), uma página de até 100 por chamada; `after` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the HubSpot companies (name, domain, industry, city, state, country, phone, website and dates), one page of up to 100 per call; `after` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Empresas', en: 'Companies' },
  properties: [
    'name',
    'domain',
    'industry',
    'city',
    'state',
    'country',
    'phone',
    'website',
    'createdate',
    'hs_lastmodifieddate',
  ],
})
