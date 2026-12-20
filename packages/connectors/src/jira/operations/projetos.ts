import type { Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { rowsOf, siteRoute } from './route.ts'

// PageBeanProject: `isLast` says whether this is the last page.
const output = z
  .looseObject({ values: z.array(z.record(z.string(), z.unknown())), isLast: z.boolean() })
  .transform((page): Rows => ({ linhas: page.values, temMais: !page.isLast }))

/** The OpenAPI's `maximum` of `maxResults`. */
const PAGE_ROWS = 100

export const projetos = defineOperation({
  id: 'projetos',
  class: 'read',
  subject: 'projetos',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os projetos do site que a conta vê, por chave, uma página por chamada; `inicio` é a posição do primeiro projeto da página.',
    en: 'Lists the projects on the site the account can see, by key, one page per call; `inicio` is the position of the first project of the page.',
  },
  label: { 'pt-BR': 'Projetos', en: 'Projects' },
  input: z.object({
    inicio: z.number().int().min(0).optional(),
    limite: z.number().int().min(1).max(PAGE_ROWS).optional(),
  }),
  list: {
    paging: { kind: 'OFFSET', offset: 'inicio', limit: 'limite', max: PAGE_ROWS, ceiling: null },
    changed: null,
  },
  output,
  answer: rowsOf(output),
  probe: () => ({ limite: 5 }),
  // developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-projects/, GET /rest/api/3/project/search.
  request: (input, account) =>
    get(siteRoute(account, '/project/search'), {
      startAt: input.inicio,
      maxResults: input.limite,
    }),
})
