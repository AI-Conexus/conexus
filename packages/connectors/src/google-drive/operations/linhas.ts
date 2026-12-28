import { defineOperation, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead as read } from '../../google.ts'
import { FIRST_ROW, Grid, gridRequest, rangeOf, rowsOf, SpreadsheetId, TabTitle } from '../sheet.ts'
import { abas } from './abas.ts'

/** The most rows of a page: a rule of the card, since Sheets states no limit for a range. */
const PAGE_ROWS = 500

const Tab = z.object({ planilha: SpreadsheetId, nome: TabTitle })

const output = Grid.transform(rowsOf)

export const linhas = defineOperation({
  id: 'linhas',
  class: 'read',
  subject: 'planilhas',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lê as linhas de uma aba; a primeira linha da aba dá os nomes das colunas, e `linha` diz o número da linha. `cursor` traz a página seguinte, devolvida em `seguinte`.',
    en: "Reads a tab's rows; the tab's first row names the columns, and `linha` says the row number. `cursor` brings the next page, returned in `seguinte`.",
  },
  label: { 'pt-BR': 'Linhas', en: 'Rows' },
  input: z.object({
    planilha: SpreadsheetId,
    aba: TabTitle,
    cursor: z
      .string()
      .regex(/^[1-9]\d{0,7}$/)
      .optional(),
    limit: z.int().min(1).max(PAGE_ROWS).optional(),
  }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'cursor',
      limit: 'limit',
      max: PAGE_ROWS,
      start: {},
      // The cursor is a row number: it has no age.
      ttlMs: Number.MAX_SAFE_INTEGER,
    },
    changed: null,
  },
  output,
  answer: (answer) => read(answer, output),
  from: [abas.id],
  probe: (earlier) => {
    const rows = Rows.safeParse(earlier.get(abas.id)).data
    const first = Tab.safeParse(rows?.linhas[0]).data
    return first === undefined ? null : { planilha: first.planilha, aba: first.nome, limit: 5 }
  },
  request: (input) => {
    const from = Number(input.cursor ?? FIRST_ROW)
    const to = from + (input.limit ?? 100) - 1
    return gridRequest(input.planilha, [rangeOf(input.aba, 1, 1), rangeOf(input.aba, from, to)])
  },
})
