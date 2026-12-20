import { readFileSync } from 'node:fs'
import {
  AccountRef,
  defineConnector,
  oauth2Code,
  readSkill,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { tables } from './copy-tables.ts'
import { categorias } from './operations/financeiro.ts'
import { contaAzulOperations, contaAzulSubjects } from './operations/index.ts'
import { refusals } from './refusals.ts'

/** The connected company (`retornaEmpresaDaContaConectada`): `id_empresa` names it, and the revocation takes it. */
const Company = z
  .looseObject({
    id_empresa: z.union([z.string().min(1), z.int().nonnegative().transform(String)]),
    nome_fantasia: z.string().nullish(),
    razao_social: z.string().nullish(),
  })
  .transform(({ id_empresa, nome_fantasia, razao_social }) => ({
    ref: AccountRef.parse(id_empresa),
    label: nome_fantasia || razao_social || `Empresa ${id_empresa}`,
  }))

export const contaAzul = defineConnector({
  id: 'conta-azul',
  name: 'Conta Azul',
  version: '1.0.0',
  // developers.contaazul.com/makingcalls: every read goes to api-v2.contaazul.com.
  origin: 'https://api-v2.contaazul.com',
  auth: oauth2Code({
    // EXCLUSIVE until the recording session measures whether a renewal ends the earlier access key
    // (0077; card #2245, U3, measure 1). The renewal key is good once (`renewingaccesstoken`).
    credentialClass: 'EXCLUSIVE',
    app: { from: 'installation' },
    authorize: {
      // The address the official n8n node of Conta Azul authorizes at (ContaAzul/n8n-nodes-contaazul
      // at 09544ee1, credentials/ContaAzulOAuth2Api.credentials.ts:32). The `requestingcode` page
      // shows login.contaazul.com/#/oauth/authorize; which one takes the login is U3, measure 3.
      url: 'https://api-v2.contaazul.com/oauth/authorize',
      // `requestingcode` and `changecode` name no PKCE parameter: none is sent.
      pkce: 'NONE',
      // `requestingcode`: the fixed scope, the ERP's administrator access.
      params: { scope: 'openid profile aws.cognito.signin.user.admin' },
    },
    // `changecode` and `renewingaccesstoken`: the app's keys only in `Authorization: Basic`.
    token: { path: '/oauth/token', clientAuth: 'BASIC' },
    answer: rfc6749Answer,
    // `revokingaccess`: the connection's own bearer and the company's `id_empresa`; 204 twice.
    revoke: { method: 'DELETE', path: '/oauth/connections/{account}' },
    // `renewingaccesstoken`: every failed renewal is 400 `invalid_grant`, its `error_subtype` saying
    // why (revoked, a spent key, a malformed Basic), and each one asks the person to connect again.
    refusals: { grant: ['invalid_grant'], app: [] },
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: { path: '/v1/pessoas/conta-conectada', answer: Company },
  },
  category: { 'pt-BR': 'ERP', en: 'ERP' },
  summary: {
    'pt-BR':
      'O ERP da pequena empresa: o financeiro, as vendas e os cadastros, copiados para o lago.',
    en: 'The small business ERP: finance, sales and records, copied to the lake.',
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  // Amounts come with cents (`valor_venda`, `total`, `nao_pago`): each keeps its digits.
  numbers: 'EXACT',
  perProject: 'many',
  // `commonmistakes`: up to 600 calls a minute and 10 a second for each connected company.
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: contaAzulSubjects,
  operations: contaAzulOperations,
  refusals,
  check: categorias,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
