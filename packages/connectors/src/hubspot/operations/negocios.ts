import { listRead } from './shared.ts'

export const negocios = listRead({
  id: 'negocios',
  object: 'deals',
  subject: 'negocios',
  summary: {
    'pt-BR':
      'Lista os negócios do HubSpot (nome, etapa, funil, valor e datas), uma página de até 100 por chamada; `after` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the HubSpot deals (name, stage, pipeline, amount and dates), one page of up to 100 per call; `after` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Negócios', en: 'Deals' },
  properties: [
    'dealname',
    'dealstage',
    'pipeline',
    'amount',
    'closedate',
    'createdate',
    'hs_lastmodifieddate',
  ],
})
