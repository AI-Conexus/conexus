import { readFileSync } from 'node:fs'
import {
  AccountRef,
  defineConnector,
  oauth2Code,
  readSkill,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { meuSistemaOperations, meuSistemaSubjects } from './operations/index.ts'
import { registros } from './operations/registros.ts'
import { recording } from './recordings.ts'

const Person = z
  .object({ id: z.string().min(1), email: z.string().min(1) })
  .transform(({ id, email }) => ({ ref: AccountRef.parse(id), label: email }))

const refusal = recording('recusa-chave-errada')

export const meuSistema = defineConnector({
  id: 'meu-sistema',
  name: 'Meu Sistema',
  version: '1.0.0',
  origin: 'https://api.meu-sistema.invalid',
  auth: oauth2Code({
    // meu-sistema.invalid: EXCLUSIVE until a measure shows a renewal ends no earlier key (0077).
    credentialClass: 'EXCLUSIVE',
    app: { from: 'installation' },
    // docs.meu-sistema.invalid/oauth: the login page, PKCE and the scopes of the reads.
    authorize: {
      url: 'https://login.meu-sistema.invalid/authorize',
      pkce: 'S256',
      params: { scope: 'registros.read' },
    },
    // docs.meu-sistema.invalid/oauth: where a code or a renewal key becomes a token.
    token: { path: '/token' },
    answer: rfc6749Answer,
    // docs.meu-sistema.invalid/oauth: the error codes of a dead login and of a wrong app.
    refusals: { grant: ['invalid_grant'], app: ['invalid_client'] },
  }),
  // docs.meu-sistema.invalid/me: the route that says whose account it is, its id and its e-mail.
  account: { kind: 'reported', exclusive: true, who: { path: '/me', answer: Person } },
  // meu-sistema.invalid: the group Integrações shows it under.
  category: { 'pt-BR': 'CRM', en: 'CRM' },
  summary: {
    'pt-BR': 'O que a empresa guarda no Meu Sistema.',
    en: 'What the company keeps in Meu Sistema.',
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  // docs.meu-sistema.invalid: EXACT when an amount has decimals or an integer passes 2^53.
  numbers: 'DOUBLE',
  // meu-sistema.invalid: how many of its connections one Projeto uses, one or many.
  perProject: 'many',
  // docs.meu-sistema.invalid/limits: counted by our APP or by each ACCOUNT.
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: meuSistemaSubjects,
  operations: meuSistemaOperations,
  refusals: [
    { operation: registros.id, status: refusal.status, body: refusal.body, kind: 'TOKEN_EXPIRED' },
  ],
  check: registros,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
})
