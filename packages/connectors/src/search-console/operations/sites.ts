import type { Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../../google.ts'

/** A property as Search Console writes it: a URL prefix, a domain or a platform profile. */
export const Site = z
  .string()
  .max(500)
  .regex(/^(?:https?:\/\/|sc-domain:|sc-creator-profile:)[^\s\\@?#]+$/)
  .refine((site) => !site.includes('..'))

/** developers.google.com/webmaster-tools/v1/sites: the permission of a person who never verified. */
export const UNVERIFIED = 'siteUnverifiedUser'

/** developers.google.com/webmaster-tools/v1/sites/list: an account with no site has no `siteEntry`. */
export const SiteList = z.object({
  siteEntry: z.array(z.object({ siteUrl: z.string(), permissionLevel: z.string() })).default([]),
})

export function sitesRequest() {
  return get('/webmasters/v3/sites')
}

/** developers.google.com/webmaster-tools/v1/sites/get. */
export function siteRequest(site: string) {
  return get(`/webmasters/v3/sites/${encodeURIComponent(site)}`)
}

const output = SiteList.transform(
  ({ siteEntry }): Rows => ({
    linhas: siteEntry.map((each) => ({ site: each.siteUrl, permissao: each.permissionLevel })),
    temMais: false,
  }),
)

export const sites = defineOperation({
  id: 'sites',
  class: 'read',
  subject: 'busca',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os sites da conta no Search Console, com a permissão de cada um; o campo `site` é o que as outras leituras pedem.',
    en: "Lists the account's Search Console sites, with the permission on each; the `site` field is what the other reads ask for.",
  },
  label: { 'pt-BR': 'Sites', en: 'Sites' },
  input: z.object({}),
  output,
  answer: (answer) => googleRead(answer, output),
  probe: () => ({}),
  request: () => sitesRequest(),
})
