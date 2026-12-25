// The two Google hosts' shapes of a spreadsheet: the requests for its tabs and cells, and how a
// cell of the Sheets API becomes the lake's text, by the kit's one step for every spreadsheet.
import type { GridCell, ProviderRequest, Rows } from '@conexus/connector-sdk'
import { columnNamesOf, columnsAfterGap, get, post, textOfCell } from '@conexus/connector-sdk'
import { z } from 'zod'

/** The one kind of file the person picks, and the one the list asks for. */
export const SPREADSHEET_TYPE = 'application/vnd.google-apps.spreadsheet'

/** The id Drive gives a file: what a spreadsheet's address carries. */
export const SpreadsheetId = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/)

/** A tab's title, at most the 100 characters Sheets allows. */
export const TabTitle = z.string().min(1).max(100)

/** The first row is the header, so the rows of a tab start at the second. */
export const FIRST_ROW = 2

/** The column that says which row of the spreadsheet a row of the table is. */
export const ROW_COLUMN = 'linha'

// developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get: the title, and
// of each tab its id, name, type and size.
const TABS_FIELDS =
  'spreadsheetId,properties.title,sheets.properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount))'

export function tabsRequest(spreadsheet: string): ProviderRequest {
  return { ...get(`/v4/spreadsheets/${spreadsheet}`, { fields: TABS_FIELDS }), to: 'sheets' }
}

export const Tabs = z.object({
  spreadsheetId: SpreadsheetId,
  properties: z.object({ title: z.string() }),
  sheets: z.array(
    z.object({
      properties: z.object({
        sheetId: z.int().min(0),
        title: TabTitle,
        sheetType: z.string().optional(),
        gridProperties: z
          .object({ rowCount: z.int().min(0), columnCount: z.int().min(0) })
          .optional(),
      }),
    }),
  ),
})

/** The tabs that hold cells: a chart or a data source sheet has none to copy. */
export function gridTabs(tabs: z.infer<typeof Tabs>) {
  return tabs.sheets.flatMap(({ properties }) =>
    (properties.sheetType ?? 'GRID') === 'GRID' ? [properties] : [],
  )
}

/** `'Tab name'!2:101`, the A1 notation, where a quote in the name is written twice. */
export function rangeOf(tab: string, from: number, to: number): string {
  return `'${tab.replaceAll("'", "''")}'!${from}:${to}`
}

// The cells with their types, and `rowMetadata`: one entry a row of the range that the grid holds,
// since `rowData` leaves out the empty rows at its end.
const GRID_FIELDS =
  'sheets(properties(gridProperties(rowCount)),data(startRow,rowMetadata(pixelSize),rowData(values(formattedValue,effectiveValue,effectiveFormat(numberFormat(type))))))'

/**
 * developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/getByDataFilter: the
 * ranges go in the body, since a query holds one `ranges` only and a page needs the header too.
 */
export function gridRequest(spreadsheet: string, ranges: readonly string[]): ProviderRequest {
  return {
    ...post(`/v4/spreadsheets/${spreadsheet}:getByDataFilter`, {
      dataFilters: ranges.map((a1Range) => ({ a1Range })),
    }),
    query: { fields: GRID_FIELDS },
    to: 'sheets',
  }
}

const Cell = z.object({
  formattedValue: z.string().optional(),
  effectiveValue: z
    .object({
      stringValue: z.string().optional(),
      numberValue: z.number().optional(),
      boolValue: z.boolean().optional(),
    })
    .optional(),
  effectiveFormat: z.object({ numberFormat: z.object({ type: z.string() }).optional() }).optional(),
})
type Cell = z.infer<typeof Cell>

const GridData = z.object({
  startRow: z.int().min(0).optional(),
  rowData: z.array(z.object({ values: z.array(Cell).optional() })).optional(),
  rowMetadata: z.array(z.unknown()).optional(),
})

export const Grid = z.object({
  sheets: z
    .array(
      z.object({
        properties: z.object({ gridProperties: z.object({ rowCount: z.int().min(0) }) }),
        data: z.array(GridData).optional(),
      }),
    )
    .min(1),
})
type Sheet = z.infer<typeof Grid>['sheets'][number]

const DATED = new Map([
  ['DATE', 'date'],
  ['DATE_TIME', 'timestamp'],
  ['TIME', 'time'],
] as const)

function gridCell({ formattedValue, effectiveValue, effectiveFormat }: Cell): GridCell {
  const { stringValue, boolValue, numberValue } = effectiveValue ?? {}
  if (stringValue !== undefined) return { type: 'text', value: stringValue }
  if (boolValue !== undefined) return { type: 'boolean', value: boolValue }
  if (numberValue !== undefined) {
    const format = effectiveFormat?.numberFormat?.type
    const dated = [...DATED].find(([name]) => name === format)?.[1]
    return { type: dated ?? 'number', value: numberValue }
  }
  // An error cell keeps what the sheet shows (`#REF!`), as Airbyte reads it.
  return formattedValue === undefined ? null : { type: 'text', value: formattedValue }
}

/** The titles of the header row, as the sheet shows them. */
function headerOf(sheet: Sheet): string[] {
  const header = sheet.data?.find(({ startRow }) => (startRow ?? 0) === 0)
  return (header?.rowData?.[0]?.values ?? []).map((cell) => cell.formattedValue ?? '')
}

/** The columns the header row names, after the row column. */
export function columnsOf(sheet: Sheet): string[] {
  return columnNamesOf(headerOf(sheet), [ROW_COLUMN])
}

/** The titled columns after an empty title, which the copy leaves out. */
export function skippedOf(sheet: Sheet): number {
  return columnsAfterGap(headerOf(sheet))
}

/** One page of a tab's rows, each with its row number; a row with no value is left out. */
export function rowsOf(grid: z.infer<typeof Grid>): Rows {
  const [sheet] = grid.sheets
  if (sheet === undefined) return { linhas: [], temMais: false }
  const columns = columnsOf(sheet)
  const page = sheet.data?.find(({ startRow }) => (startRow ?? 0) > 0)
  const first = page?.startRow ?? 0
  const linhas = (page?.rowData ?? []).flatMap((row, at) => {
    const cells = columns.map((name, column) => {
      const cell = row.values?.[column]
      return [name, cell === undefined ? null : textOfCell(gridCell(cell))] as const
    })
    if (cells.every(([, value]) => value === null)) return []
    return [{ [ROW_COLUMN]: first + at + 1, ...Object.fromEntries(cells) }]
  })
  const end = first + (page?.rowMetadata?.length ?? 0)
  const more = page !== undefined && end < sheet.properties.gridProperties.rowCount
  return { linhas, temMais: more, ...(more ? { seguinte: String(end + 1) } : {}) }
}
