import { readFileSync } from 'node:fs'
import type { LocalizedText } from '@conexus/connector-sdk'
import {
  AccountRef,
  defineConnector,
  defineTables,
  oauth2Code,
  readSkill,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { contatos } from './operations/contatos.ts'
import { hubspotOperations, hubspotSubjects } from './operations/index.ts'
import { notaNoContato } from './operations/nota.ts'

const SKILL = new URL('./skill/', import.meta.url)

const LOGO = readFileSync(new URL('./logo.svg', import.meta.url), 'utf8')

function property(
  name: string,
  type: 'text' | 'numeric' | 'timestamp',
  description: LocalizedText,
) {
  return { name, type, description, path: `properties.${name}` }
}

/** The deals as a table: the list read's own paging, every record each run (the read follows no change). */
const tables = defineTables({
  declared: [
    {
      name: 'negocios',
      label: { 'pt-BR': 'Negócios', en: 'Deals' },
      description: {
        'pt-BR': 'Cada negócio do HubSpot: o nome, a etapa, o funil, o valor e as datas.',
        en: 'Each HubSpot deal: the name, the stage, the pipeline, the amount and the dates.',
      },
      group: 'negocios',
      source: { kind: 'OPERATION', operation: 'negocios', input: {} },
      key: ['id'],
      mode: { kind: 'FULL' },
      deletes: { kind: 'WHOLE_READ' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          {
            name: 'id',
            type: 'text',
            description: { 'pt-BR': 'O id do negócio no HubSpot', en: 'The deal id in HubSpot' },
            path: 'id',
          },
          property('dealname', 'text', { 'pt-BR': 'O nome do negócio', en: 'The deal name' }),
          property('dealstage', 'text', {
            'pt-BR': 'A etapa do negócio no funil',
            en: "The deal's stage in the pipeline",
          }),
          property('pipeline', 'text', { 'pt-BR': 'O funil', en: 'The pipeline' }),
          property('amount', 'numeric', { 'pt-BR': 'O valor', en: 'The amount' }),
          property('closedate', 'timestamp', {
            'pt-BR': 'A data de fechamento',
            en: 'The close date',
          }),
          property('createdate', 'timestamp', {
            'pt-BR': 'A data de criação',
            en: 'The creation date',
          }),
          property('hs_lastmodifieddate', 'timestamp', {
            'pt-BR': 'A última alteração',
            en: 'The last change',
          }),
        ],
      },
    },
  ],
})

export const hubspot = defineConnector({
  id: 'hubspot',
  name: 'HubSpot',
  version: '1.0.0',
  origin: 'https://api.hubapi.com',
  // A confirmar na gravação (9.1): that HubSpot takes PKCE S256, the token path, the answer's shape,
  // the refusals and where the call limit is counted. The shelf gives the pages and the origin
  // (nango providers.yaml:13028-13045) and the answer is RFC 6749 §5.1.
  auth: oauth2Code({
    credentialClass: 'EXCLUSIVE',
    app: { from: 'installation' },
    authorize: {
      url: 'https://app.hubspot.com/oauth/authorize',
      pkce: 'S256',
      params: {
        scope:
          'oauth crm.objects.contacts.read crm.objects.companies.read crm.objects.deals.read crm.objects.contacts.write settings.account.read',
      },
    },
    token: { path: '/oauth/2026-09/token' },
    answer: rfc6749Answer,
    refusals: { grant: ['invalid_grant'], app: ['invalid_client'] },
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: {
      path: '/account-info/v3/details',
      answer: z.object({ portalId: z.number().int() }).transform(({ portalId }) => ({
        ref: AccountRef.parse(String(portalId)),
        label: `Portal ${portalId}`,
      })),
    },
  },
  category: { 'pt-BR': 'CRM', en: 'CRM' },
  summary: {
    'pt-BR': 'O CRM onde a empresa guarda contatos, empresas e negócios.',
    en: 'The CRM where the company keeps contacts, companies and deals.',
  },
  logo: LOGO,
  numbers: 'DOUBLE',
  perProject: 'many',
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: hubspotSubjects,
  operations: hubspotOperations,
  writes: [notaNoContato],
  check: contatos,
  skill: { written: readSkill(SKILL) },
  tables,
})
