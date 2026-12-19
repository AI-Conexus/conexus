import type { Answered, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import { defineOperation, get, nativeOf, shapeOf } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleFailureOf, googleLocated } from '../../google.ts'

/** developers.google.com/workspace/gmail/api/reference/rest/v1/users.labels/list: no paging. */
const Labels = z.looseObject({ labels: z.array(z.record(z.string(), z.unknown())).default([]) })

const output = Labels.transform((found): Rows => ({ linhas: found.labels, temMais: false }))

function answer(answer: ProviderAnswer): Answered<Rows> {
  const failure = googleFailureOf(answer)
  if (failure) return failure
  const parsed = output.safeParse(answer.body)
  if (!parsed.success)
    return {
      kind: 'UNREADABLE',
      native: { ...nativeOf(answer, googleLocated), reason: shapeOf(parsed.error, answer.body) },
    }
  return parsed.data.linhas.length === 0
    ? { kind: 'OK', value: parsed.data, empty: true }
    : { kind: 'OK', value: parsed.data }
}

export const rotulos = defineOperation({
  id: 'rotulos',
  class: 'read',
  subject: 'rotulos',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista os rótulos da caixa, os do sistema e os criados pela pessoa, numa só resposta.',
    en: "Lists the mailbox's labels, the system's and the ones the person created, in one answer.",
  },
  label: { 'pt-BR': 'Rótulos', en: 'Labels' },
  input: z.object({}),
  output,
  answer,
  probe: () => ({}),
  request: () => get('/gmail/v1/users/me/labels'),
})
