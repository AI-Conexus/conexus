import type { ProviderAnswer, TableCountInput } from '@conexus/connector-sdk'
import {
  defineOperation,
  ExactNumber,
  SourceTable,
  TableCountInput as TableCountInputSchema,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { gatewayAnswer } from './answers.ts'
import { whole } from './copy-reads.ts'
import { fromSql } from './copy-where.ts'
import { pageQueryRequest, QueriedCells } from './door.ts'

/** A count answers one row with one number. Anything else is no count: a null or a blank read as 0 would end the read. */
export const Counted = ExactNumber.pipe(z.int().min(0))

const Count = z
  .object({ linhas: z.tuple([z.tuple([Counted])]), completo: z.boolean() })
  .transform(({ linhas: [[rows]], completo }) => ({ rows, completo }))

/** The answer of a statement that selects one `COUNT`. */
export function countedAnswer(answer: ProviderAnswer) {
  return whole(answer, gatewayAnswer(answer, QueriedCells.pipe(Count)))
}

export const contarLinhas = defineOperation({
  id: 'contarLinhas',
  class: 'read' as const,
  subject: 'porta',
  idempotent: true,
  summary: {
    'pt-BR': 'Conta as linhas que uma página da cópia pede ao Sankhya, sem o limite dela.',
    en: 'Counts the rows a page of the copy asks Sankhya for, without its limit.',
  },
  label: { 'pt-BR': 'Contagem da página', en: 'Page count' },
  input: TableCountInputSchema,
  output: z.object({ rows: z.int().min(0) }),
  probe: (): TableCountInput => ({
    table: SourceTable.parse('TSIEMP'),
    columns: [{ name: 'CODEMP', type: 'bigint' }],
    key: ['CODEMP'],
    filter: { kind: 'ALL' },
    after: null,
  }),
  request: (input) => pageQueryRequest(`SELECT COUNT(*) AS N ${fromSql(input)}`),
  answer: countedAnswer,
})
