// An invented system whose login gives no refresh token: the code's short key is traded for a long one, and the long one renews itself.
import {
  AccountRef,
  defineConnector,
  defineOperation,
  get,
  oauth2Code,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { reading } from './test-connector-reading.ts'

const Items = z.object({ items: z.array(z.string()) })

const itens = defineOperation({
  id: 'itens',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lista os itens do cofre.', en: "Lists the vault's items." },
  label: { 'pt-BR': 'Itens', en: 'Items' },
  input: z.object({}),
  output: Items,
  probe: () => ({}),
  request: () => get('/itens'),
  answer: reading(Items),
})

export const cofre = defineConnector({
  id: 'cofre',
  name: 'Cofre',
  version: '1.0.0',
  origin: 'https://cofre.test',
  auth: oauth2Code({
    credentialClass: 'EXCLUSIVE',
    app: { from: 'installation' },
    authorize: { url: 'https://cofre.test/autorizar', pkce: 'S256', params: { scope: 'itens' } },
    token: { path: '/token' },
    longLived: {
      exchange: {
        path: '/trocar',
        query: { grant_type: 'trocar', client_secret: '{secret}', access_token: '{key}' },
      },
      renew: { path: '/renovar', query: { grant_type: 'renovar', access_token: '{key}' } },
    },
    answer: rfc6749Answer,
    refusals: { grant: ['invalid_grant'], app: ['invalid_client'] },
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: {
      path: '/eu',
      answer: z
        .object({ id: z.string(), name: z.string() })
        .transform(({ id, name }) => ({ ref: AccountRef.parse(id), label: name })),
    },
  },
  category: 'erp',
  summary: { 'pt-BR': 'Um sistema inventado de cofre.', en: 'An invented vault system.' },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
  numbers: 'DOUBLE',
  perProject: 'one',
  subjects: { cadastros: { 'pt-BR': 'Cadastros', en: 'Records' } },
  operations: [itens],
  check: itens,
  skill: {
    written: {
      content: '---\nname: conexus-cofre\ndescription: O sistema inventado.\n---\n# Cofre\n',
      references: {},
    },
  },
})
