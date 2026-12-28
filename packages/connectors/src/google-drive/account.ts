// The tables each account has of its own: one a tab of each picked spreadsheet. A place is a
// spreadsheet; the kit lists the places, asks each one's tabs and reads each tab's header.
import { createHash } from 'node:crypto'
import type {
  AccountTable,
  ConnectorTables,
  TableColumn,
  TableDeclaration,
} from '@conexus/connector-sdk'
import { defineOperation, defineTables, SourceTable } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead as read } from '../google.ts'
import { linhas } from './operations/linhas.ts'
import { Files, filesRequest } from './operations/planilhas.ts'
import {
  columnsOf,
  Grid,
  gridRequest,
  gridTabs,
  ROW_COLUMN,
  rangeOf,
  SpreadsheetId,
  skippedOf,
  Tabs,
  TabTitle,
  tabsRequest,
} from './sheet.ts'

/** The most pages of spreadsheets one list reads: 2,000 spreadsheets picked. */
const PAGES = 20

const Places = Files.transform(({ files, nextPageToken }) => ({
  places: files.map(({ id }) => id),
  next: nextPageToken ?? null,
}))

const lugares = defineOperation({
  id: 'lugares',
  class: 'read',
  subject: 'planilhas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista as planilhas da ligação para as tabelas.',
    en: "Lists the link's spreadsheets for its tables.",
  },
  label: { 'pt-BR': 'Planilhas das tabelas', en: 'Spreadsheets of the tables' },
  input: z.object({ after: z.string().optional() }),
  output: Places,
  answer: (answer) => read(answer, Places),
  probe: (): { after?: string } => ({}),
  request: (input) => filesRequest(100, input.after),
})

/** Where a tab is: what its columns and its rows are asked with. */
const Source = z.object({ planilha: SpreadsheetId, aba: TabTitle })

/**
 * The id of a tab's table: from the spreadsheet's id and the tab's own, so a rename keeps it. A
 * spreadsheet's id is longer than a table id takes, and holds characters it does not.
 */
function idOf(spreadsheet: string, tab: number): string {
  return `t_${createHash('sha256').update(spreadsheet).digest('hex').slice(0, 24)}_${tab}`
}

const Found = Tabs.transform((tabs) => ({
  tables: gridTabs(tabs).map(({ sheetId, title }) => ({
    id: SourceTable.parse(idOf(tabs.spreadsheetId, sheetId)),
    name: `${tabs.properties.title}: ${title}`,
    path: [tabs.properties.title, title] as const,
    input: { planilha: tabs.spreadsheetId, aba: title },
  })),
}))

const folhas = defineOperation({
  id: 'folhas',
  class: 'read',
  subject: 'planilhas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista as abas de uma planilha para as tabelas.',
    en: "Lists a spreadsheet's tabs for its tables.",
  },
  label: { 'pt-BR': 'Abas das tabelas', en: 'Tabs of the tables' },
  input: z.object({ place: SpreadsheetId }),
  output: Found,
  answer: (answer) => read(answer, Found),
  probe: () => null,
  request: (input) => tabsRequest(input.place),
})

const Columns = Grid.transform(
  ({ sheets: [sheet] }): { columns: TableColumn[]; skipped: number } => ({
    columns: [
      { name: ROW_COLUMN, type: 'bigint', description: 'Número da linha na planilha.' },
      ...(sheet === undefined ? [] : columnsOf(sheet)).map((name) => ({
        name,
        type: 'text' as const,
        description: null,
      })),
    ],
    skipped: sheet === undefined ? 0 : skippedOf(sheet),
  }),
)

const colunas = defineOperation({
  id: 'colunas',
  class: 'read',
  subject: 'planilhas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lê os nomes das colunas de uma aba.',
    en: "Reads a tab's column names.",
  },
  label: { 'pt-BR': 'Colunas', en: 'Columns' },
  input: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  output: Columns,
  answer: (answer) => read(answer, Columns),
  probe: () => null,
  request: (input) => {
    const { planilha, aba } = Source.parse(input)
    return gridRequest(planilha, [rangeOf(aba, 1, 1)])
  },
})

function declare({
  id,
  name,
  input,
}: Pick<AccountTable, 'id' | 'name' | 'input'>): TableDeclaration {
  const [table] = defineTables({
    declared: [
      {
        name: id,
        label: { 'pt-BR': name, en: name },
        description: {
          'pt-BR': 'Uma aba de uma planilha do Google, lida inteira a cada rodada.',
          en: 'A tab of a Google spreadsheet, read whole at each round.',
        },
        group: 'planilhas',
        source: { kind: 'OPERATION', operation: linhas.id, input, id },
        key: [ROW_COLUMN],
        mode: { kind: 'FULL' },
        deletes: { kind: 'WHOLE_READ' },
        history: false,
        columns: { kind: 'DISCOVERED', exclude: [] },
      },
    ],
  }).declared
  if (table === undefined) throw new Error(`${id} declares no table`)
  return table
}

export const tables: ConnectorTables = defineTables({
  declared: [],
  account: { places: lugares, tables: folhas, columns: colunas, pages: PAGES, declare },
})
