import { readFileSync } from 'node:fs'
import {
  AccountRef,
  defineConnector,
  oauth2Code,
  readSkill,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { conta } from './operations/conta.ts'
import { mercadoLivreOperations, mercadoLivreSubjects } from './operations/index.ts'

const Seller = z
  .object({
    id: z.union([z.string().min(1), z.number().int()]).transform(String),
    nickname: z.string().min(1),
  })
  .transform(({ id, nickname }) => ({
    ref: AccountRef.parse(id),
    label: nickname,
  }))

export const mercadoLivre = defineConnector({
  id: 'mercado-livre',
  name: 'Mercado Livre',
  version: '1.0.0',
  origin: 'https://api.mercadolibre.com',
  // The access key lasts 6 h; the refresh key 6 months, single use, only the last one counts; the
  // redirect address is fixed and https; the body goes in the form (autenticacao-e-autorizacao,
  // desenvolvimento-seguro). The scopes (read, offline access) are marked on the app, not here.
  auth: oauth2Code({
    credentialClass: 'EXCLUSIVE',
    app: { from: 'installation' },
    authorize: {
      url: 'https://auth.mercadolivre.com.br/authorization',
      pkce: 'S256',
      params: {},
    },
    token: { path: '/oauth/token' },
    // Revokes the app's permission for the user, with the seller's own bearer
    // (developers.mercadolivre.com.br/pt_br/gerenciamento-de-vendas/usuarios-e-aplicativos).
    revoke: { method: 'DELETE', path: '/users/{account}/applications/{app}' },
    answer: rfc6749Answer,
    refusals: {
      grant: ['invalid_grant', 'unauthorized_client'],
      app: ['invalid_client', 'unauthorized_application', 'invalid_scope'],
    },
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: { path: '/users/me', answer: Seller },
  },
  category: { 'pt-BR': 'Marketplace', en: 'Marketplace' },
  summary: {
    'pt-BR': 'O marketplace onde a loja vende: anúncios, pedidos, envios, perguntas e reclamações.',
    en: 'The marketplace where the store sells: listings, orders, shipments, questions and claims.',
  },
  // The provider's official symbol, without the written name (founder, 2026-10-29).
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'EXACT',
  perProject: 'many',
  callLimit: { countedBy: 'APP' }, // "per Client ID (application)": one Conexus app serves every company
  subjects: mercadoLivreSubjects,
  operations: mercadoLivreOperations,
  check: conta,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
})
