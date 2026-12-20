import { readFileSync } from 'node:fs'
import { ACCOUNT_REFUSED, AccountRef, defineConnector, readSkill } from '@conexus/connector-sdk'
import { z } from 'zod'
import { ATLASSIAN_API, atlassianLogin } from '../atlassian.ts'
import { tables } from './copy-tables.ts'
import { jiraOperations, jiraSubjects } from './operations/index.ts'
import { tarefas } from './operations/tarefas.ts'

const Site = z.looseObject({ id: AccountRef, name: z.string().min(1) })

/**
 * The sites the grant opens (`accessible-resources`). A grant is one per app and Atlassian
 * account, and "existing access tokens will give you access to all sites" the person added to it
 * (developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/): a connection is one site, so a
 * grant with more than one is refused, never linked to the first (card #2176, decision 1).
 */
const OneSite = z
  .array(Site)
  .min(1)
  .refine((sites) => sites.length <= 1, { params: ACCOUNT_REFUSED })
  .pipe(z.tuple([Site]))
  .transform(([site]) => ({ ref: site.id, label: site.name }))

export const jira = defineConnector({
  id: 'jira',
  name: 'Jira',
  version: '1.0.0',
  origin: ATLASSIAN_API,
  // Renewal keys rotate, and each renewal disables the key it used (the 3LO page, "Use a refresh
  // token"): EXCLUSIVE until the measurement of #2220 says otherwise.
  auth: atlassianLogin({ scopes: ['read:jira-work'], credentialClass: 'EXCLUSIVE' }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: {
      path: '/oauth/token/accessible-resources',
      answer: OneSite,
      refusal: {
        'pt-BR': 'Esta conta abre mais de um site do Jira. Use uma conta com um site só.',
        en: 'This account opens more than one Jira site. Use an account with a single site.',
      },
    },
  },
  category: { 'pt-BR': 'Projetos', en: 'Projects' },
  summary: {
    'pt-BR': 'As tarefas, os projetos e os campos de um site do Jira, copiados para o lago.',
    en: 'The issues, projects and fields of a Jira site, copied to the lake.',
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // 65,000 points an hour for the whole app, shared by every company, and a page of 100 issues
  // costs about 101 (developer.atlassian.com/cloud/jira/platform/rate-limiting/). The pace by that
  // quota is #2226's; until it is in `main`, a large first copy may stop midway.
  callLimit: { countedBy: 'APP' },
  subjects: jiraSubjects,
  operations: jiraOperations,
  // No `refusals`: they are the real service's answers (`RecordedRefusal`), recorded at gate 2.
  check: tarefas,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
