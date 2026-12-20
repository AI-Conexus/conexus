import type { Rows } from '@conexus/connector-sdk'
import { defineOperation, get, Instant } from '@conexus/connector-sdk'
import { z } from 'zod'
import { rowsOf, siteRoute } from './route.ts'

type Json = unknown

/**
 * A user object of Jira (the `User` schema: `accountId`, `displayName`, `emailAddress`, ...) is
 * kept as its `accountId` only, wherever it is: no name or e-mail leaves Jira (card #2176, decision
 * A1; developer.atlassian.com/cloud/jira/platform/user-privacy-developer-guide/).
 */
function withoutPeople(value: Json): Json {
  if (Array.isArray(value)) return value.map(withoutPeople)
  if (value === null || typeof value !== 'object') return value
  const accountId: unknown = Reflect.get(value, 'accountId')
  if (typeof accountId === 'string') return accountId
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, withoutPeople(inner)]),
  )
}

const CUSTOM = /^customfield_\d+$/

/** An issue as a row: its own fields, and the site's custom fields apart in `personalizados`, by id. */
function rowOf(issue: Readonly<Record<string, Json>>): Readonly<Record<string, Json>> {
  const { fields, ...rest } = issue
  const all = fields !== null && typeof fields === 'object' ? Object.entries(fields) : []
  const own = all.filter(([id]) => !CUSTOM.test(id))
  const custom = all.filter(([id]) => CUSTOM.test(id))
  return Object.freeze({
    ...rest,
    fields: withoutPeople(Object.fromEntries(own)),
    personalizados: withoutPeople(Object.fromEntries(custom)),
  })
}

// SearchAndReconcileResults: "nextPageToken ... is not included in the response for the last page".
const output = z
  .looseObject({
    issues: z.array(z.record(z.string(), z.unknown())),
    isLast: z.boolean(),
    nextPageToken: z.string().min(1).max(4000).optional(),
  })
  .transform(
    (page): Rows => ({
      linhas: page.issues.map(rowOf),
      temMais: !page.isLast,
      ...(page.nextPageToken === undefined ? {} : { seguinte: page.nextPageToken }),
    }),
  )

/** The card's page size (#2221); the OpenAPI allows more, but fewer come when many fields are asked. */
const PAGE_ROWS = 100

/** The OpenAPI: "This token will expire in 7 days." */
const TOKEN_LASTS_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The search refuses a JQL with no restriction ("requires a bounded query"), so the first read asks
 * `updated >= 0`. A number in JQL is epoch milliseconds (support.atlassian.com/jira-software-cloud/docs/jql-fields/),
 * and `created` never moves, so the order holds while pages are read (card #2176, decision 2).
 */
export function jqlOf(desde: string | undefined): string {
  const since = desde === undefined ? 0 : Date.parse(desde)
  return `updated >= ${since} ORDER BY created ASC`
}

export const tarefas = defineOperation({
  id: 'tarefas',
  class: 'read',
  subject: 'tarefas',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista as tarefas de todos os projetos do site, as mais antigas primeiro, uma página por chamada; `pagina` traz a página seguinte, devolvida em `seguinte`, e `desde` traz só as que mudaram desde um instante. Uma pessoa vem só pelo seu `accountId`.',
    en: 'Lists the issues of every project on the site, oldest first, one page per call; `pagina` brings the next page, returned in `seguinte`, and `desde` brings only the ones changed since a given instant. A person comes only as their `accountId`.',
  },
  label: { 'pt-BR': 'Tarefas', en: 'Issues' },
  input: z.object({
    pagina: z.string().min(1).max(4000).optional(),
    limite: z.number().int().min(1).max(PAGE_ROWS).optional(),
    desde: Instant.optional(),
  }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'pagina',
      limit: 'limite',
      max: PAGE_ROWS,
      start: {},
      ttlMs: TOKEN_LASTS_MS,
    },
    changed: { input: 'desde', field: 'fields.updated' },
  },
  output,
  answer: rowsOf(output),
  probe: () => ({ limite: 5 }),
  // developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/, GET /rest/api/3/search/jql.
  request: (input, account) =>
    get(siteRoute(account, '/search/jql'), {
      jql: jqlOf(input.desde),
      fields: '*all',
      maxResults: input.limite,
      nextPageToken: input.pagina,
    }),
})
