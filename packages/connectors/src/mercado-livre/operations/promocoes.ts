import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { defineRoute, sellerOf } from './route.ts'

export const promocoes = defineRoute({
  id: 'promocoes',
  subject: 'promocoes',
  docs: 'gerenciar-ofertas',
  summary: {
    'pt-BR':
      'Lista as promoções e campanhas a que o vendedor pode aderir: tipo, status, nome e datas.',
    en: 'Lists the promotions and campaigns the seller can join: type, status, name and dates.',
  },
  label: { 'pt-BR': 'Promoções', en: 'Promotions' },
  input: z.object({}),
  rowsAt: 'results',
  probe: () => ({}),
  request: (_input, account) =>
    get(`/seller-promotions/users/${sellerOf(account)}`, { app_version: 'v2' }),
})
