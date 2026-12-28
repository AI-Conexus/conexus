import { readFileSync } from 'node:fs'
import { defineConnector, readSkill } from '@conexus/connector-sdk'
import { GOOGLE_ORIGIN, googleLogin, googleWho } from '../google.ts'
import { tables } from './account.ts'
import { searchConsoleOperations, searchConsoleSubjects } from './operations/index.ts'
import { sites } from './operations/sites.ts'
import { refusals } from './refusals.ts'

export const searchConsole = defineConnector({
  id: 'search-console',
  name: 'Google Search Console',
  version: '1.0.0',
  origin: GOOGLE_ORIGIN,
  // EXCLUSIVE until a measurement shows a renewal of this grant ends no earlier key (0077).
  // developers.google.com/webmaster-tools/v1/how-tos/authorizing: the read scope.
  auth: googleLogin({
    scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
    credentialClass: 'EXCLUSIVE',
  }),
  account: { kind: 'reported', exclusive: true, who: googleWho },
  category: 'marketing',
  summary: {
    'pt-BR': 'Como as pessoas acham o site da empresa no Google: buscas, páginas e posição.',
    en: "How people find the company's site on Google: searches, pages and position.",
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // developers.google.com/webmaster-tools/limits: 1,200 a minute of each person and of each site.
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: searchConsoleSubjects,
  operations: searchConsoleOperations,
  refusals,
  check: sites,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
