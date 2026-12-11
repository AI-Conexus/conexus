import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { defineRoute } from './route.ts'

export const conta = defineRoute({
  id: 'conta',
  subject: 'conta',
  docs: 'usuarios-e-aplicativos',
  summary: {
    'pt-BR':
      'Mostra a conta do vendedor que autorizou o app: id, apelido, país, tipo e data de cadastro.',
    en: 'Shows the seller account that authorized the app: id, nickname, country, type and sign-up date.',
  },
  label: { 'pt-BR': 'Conta', en: 'Account' },
  input: z.object({}),
  rowsAt: null,
  probe: () => ({}),
  request: () => get('/users/me'),
})
