import type { ProviderRequest, Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../../google.ts'

/** developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries/list: the largest page, of accounts. */
export const PAGE_ACCOUNTS = 200

/** A page token ends at some age Google does not state; a copy starts over past this. */
const TOKEN_MS = 3_600_000

/** A property's number, which every path takes: `properties/1234` names it `1234`. */
export const PropertyId = z.string().regex(/^\d{1,20}$/)

export const PropertyName = z
  .string()
  .regex(/^properties\/\d{1,20}$/)
  .transform((name) => name.slice('properties/'.length))

export const AccountSummaries = z.object({
  accountSummaries: z
    .array(
      z.object({
        displayName: z.string().default(''),
        propertySummaries: z
          .array(z.object({ property: PropertyName, displayName: z.string().default('') }))
          .default([]),
      }),
    )
    .default([]),
  nextPageToken: z.string().min(1).optional(),
})

export function accountsRequest(pageSize: number, pageToken: string | undefined): ProviderRequest {
  return { ...get('/v1beta/accountSummaries', { pageSize, pageToken }), to: 'admin' }
}

/** developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/properties/get. */
export function propertyRequest(id: string): ProviderRequest {
  return { ...get(`/v1beta/properties/${id}`), to: 'admin' }
}

const output = AccountSummaries.transform(
  ({ accountSummaries, nextPageToken }): Rows => ({
    linhas: accountSummaries.flatMap((account) =>
      account.propertySummaries.map(({ property, displayName }) => ({
        propriedade: property,
        nome: displayName,
        conta: account.displayName,
      })),
    ),
    temMais: nextPageToken !== undefined,
    ...(nextPageToken === undefined ? {} : { seguinte: nextPageToken }),
  }),
)

export const propriedades = defineOperation({
  id: 'propriedades',
  class: 'read',
  subject: 'visitas',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista as propriedades do Google Analytics que a conta vê; o campo `propriedade` é o que as outras leituras pedem. Uma página traz até 200 contas; `cursor` traz a seguinte, devolvida em `seguinte`.',
    en: 'Lists the Google Analytics properties the account can see; the `propriedade` field is what the other reads ask for. A page holds up to 200 accounts; `cursor` brings the next, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Propriedades', en: 'Properties' },
  input: z.object({
    cursor: z.string().min(1).max(4000).optional(),
    limit: z.int().min(1).max(PAGE_ACCOUNTS).optional(),
  }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'cursor',
      limit: 'limit',
      max: PAGE_ACCOUNTS,
      start: {},
      ttlMs: TOKEN_MS,
    },
    changed: null,
  },
  output,
  answer: (answer) => googleRead(answer, output),
  probe: () => ({ limit: 5 }),
  request: (input) => accountsRequest(input.limit ?? PAGE_ACCOUNTS, input.cursor),
})
