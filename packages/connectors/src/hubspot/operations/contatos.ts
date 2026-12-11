import { listRead } from './shared.ts'

export const contatos = listRead({
  id: 'contatos',
  object: 'contacts',
  subject: 'contatos',
  summary: {
    'pt-BR':
      'Lista os contatos do HubSpot (nome, e-mail, telefone e datas), uma página de até 100 por chamada; `after` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the HubSpot contacts (name, e-mail, phone and dates), one page of up to 100 per call; `after` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Contatos', en: 'Contacts' },
  properties: ['email', 'firstname', 'lastname', 'phone', 'createdate', 'lastmodifieddate'],
})
