import type { Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { rowsOf, siteRoute } from './route.ts'

// The answer is the list itself, every field of the site in one answer, with no page.
const output = z
  .array(z.record(z.string(), z.unknown()))
  .transform((fields): Rows => ({ linhas: fields, temMais: false }))

export const campos = defineOperation({
  id: 'campos',
  class: 'read',
  subject: 'campos',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os campos do site numa resposta só, os do sistema e os personalizados: o id que uma tarefa usa, o nome e o tipo.',
    en: "Lists the site's fields in one answer, system and custom: the id an issue uses, the name and the type.",
  },
  label: { 'pt-BR': 'Campos', en: 'Fields' },
  input: z.object({}),
  list: { paging: { kind: 'NONE' }, changed: null },
  output,
  answer: rowsOf(output),
  probe: () => ({}),
  // developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-fields/, GET /rest/api/3/field.
  request: (_input, account) => get(siteRoute(account, '/field')),
})
