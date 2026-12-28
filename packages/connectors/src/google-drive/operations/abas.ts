import { defineOperation, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead as read } from '../../google.ts'
import { gridTabs, SpreadsheetId, Tabs, tabsRequest } from '../sheet.ts'
import { planilhas } from './planilhas.ts'

const Spreadsheet = z.object({ id: SpreadsheetId })

const output = Tabs.transform(
  (tabs): Rows => ({
    linhas: gridTabs(tabs).map(({ sheetId, title, gridProperties }) => ({
      planilha: tabs.spreadsheetId,
      id: sheetId,
      nome: title,
      linhas: gridProperties?.rowCount ?? 0,
      colunas: gridProperties?.columnCount ?? 0,
    })),
    temMais: false,
  }),
)

export const abas = defineOperation({
  id: 'abas',
  class: 'read',
  subject: 'planilhas',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista as abas de uma planilha: o nome de cada uma, quantas linhas e quantas colunas tem a grade.',
    en: "Lists a spreadsheet's tabs: the name of each, and how many rows and columns its grid has.",
  },
  label: { 'pt-BR': 'Abas', en: 'Tabs' },
  input: z.object({ planilha: SpreadsheetId }),
  output,
  answer: (answer) => read(answer, output),
  from: [planilhas.id],
  probe: (earlier) => {
    const rows = Rows.safeParse(earlier.get(planilhas.id)).data
    const first = Spreadsheet.safeParse(rows?.linhas[0]).data
    return first === undefined ? null : { planilha: first.id }
  },
  request: (input) => tabsRequest(input.planilha),
})
