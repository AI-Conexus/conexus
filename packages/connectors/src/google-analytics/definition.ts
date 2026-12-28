import { readFileSync } from 'node:fs'
import { defineConnector, readSkill } from '@conexus/connector-sdk'
import { GOOGLE_ORIGIN, googleLogin, googleWho } from '../google.ts'
import { tables } from './account.ts'
import { googleAnalyticsOperations, googleAnalyticsSubjects } from './operations/index.ts'
import { propriedades } from './operations/propriedades.ts'
import { refusals } from './refusals.ts'

export const googleAnalytics = defineConnector({
  id: 'google-analytics',
  name: 'Google Analytics',
  version: '1.0.0',
  origin: GOOGLE_ORIGIN,
  origins: {
    data: 'https://analyticsdata.googleapis.com',
    admin: 'https://analyticsadmin.googleapis.com',
  },
  // EXCLUSIVE until a measurement shows a renewal of this grant ends no earlier key (0077).
  // developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport: the read scope.
  auth: googleLogin({
    scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
    credentialClass: 'EXCLUSIVE',
  }),
  account: { kind: 'reported', exclusive: true, who: googleWho },
  category: 'marketing',
  summary: {
    'pt-BR': 'As visitas do site e do aplicativo da empresa: quantas, de onde vêm e o que veem.',
    en: "Visits to the company's site and app: how many, where from and what they see.",
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // developers.google.com/analytics/devguides/reporting/data/v1/quotas: counted per property.
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: googleAnalyticsSubjects,
  operations: googleAnalyticsOperations,
  refusals,
  check: propriedades,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
