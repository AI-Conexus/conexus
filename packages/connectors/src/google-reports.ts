// The account tables of a Google connector whose tables are fixed reports of each place (a site, a
// property): a table is one report of one place. A file beside `google.ts`, never a folder.
import type {
  AccountTable,
  ConnectorTables,
  DeclaredColumn,
  LocalizedText,
  Operation,
  ProviderRequest,
  Rows,
  TableColumnType,
  TableDeclaration,
} from '@conexus/connector-sdk'
import { defineOperation, defineTables, SourceTable } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from './google.ts'

/**
 * The page of every report, asked as one row more: the extra row alone says another page follows,
 * since an answer cannot see what was asked, so `limit` never shrinks the page. Google's report APIs
 * take far more rows than this.
 */
export const REPORT_PAGE_ROWS = 1000

/** The inputs every report has beside its place: a period, and where the page starts. */
export const REPORT_INPUT = {
  inicio: z.iso.date().optional(),
  fim: z.iso.date().optional(),
  offset: z.int().min(0).optional(),
  limit: z.int().min(1).max(REPORT_PAGE_ROWS).optional(),
}

const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })

/** The last `days` days up to the call, in Pacific time, which Search Console and YouTube count their days in. */
export function pacificPeriod(at: Date, days: number, asked: { inicio?: string; fim?: string }) {
  const fim = asked.fim ?? PACIFIC.format(at)
  const first = new Date(`${fim}T00:00:00Z`)
  first.setUTCDate(first.getUTCDate() - (days - 1))
  return { startDate: asked.inicio ?? first.toISOString().slice(0, 10), endDate: fim }
}

/** A report read: a list paged by the row it starts at. */
export function reportRead<I>(
  o: Pick<
    Operation<I, Rows, 'read'>,
    'subject' | 'summary' | 'label' | 'input' | 'output' | 'probe' | 'request'
  > & { id: string; from: readonly string[] },
) {
  return defineOperation({
    ...o,
    class: 'read',
    idempotent: true,
    list: {
      paging: {
        kind: 'OFFSET',
        offset: 'offset',
        limit: 'limit',
        max: REPORT_PAGE_ROWS,
        ceiling: null,
      },
      changed: null,
    },
    answer: (answer) => googleRead(answer, o.output),
  })
}

export function reportColumn(
  name: string,
  type: TableColumnType,
  description: LocalizedText,
): DeclaredColumn {
  return { name, type, path: name, description }
}

export type Report = Readonly<{
  /** The list read that pages the report; its input takes the table's own. */
  operation: string
  title: string
  description: LocalizedText
  key: readonly string[]
  columns: readonly DeclaredColumn[]
}>

type Account = NonNullable<ConnectorTables['account']>

/**
 * The tables of one place, named by the report and by `key`, a short id of the place: the id is all
 * a marked table is declared again from.
 */
export function reportsOf(
  reports: Readonly<Record<string, Report>>,
  place: Readonly<{ key: string; name: string; input: AccountTable['input'] }>,
): AccountTable[] {
  return Object.entries(reports).map(([report, { title }]) => ({
    id: SourceTable.parse(`${report}_${place.key}`),
    name: `${place.name}: ${title}`,
    path: [place.name, title] as const,
    input: place.input,
  }))
}

const NoColumns = z.unknown().transform(() => ({ columns: [] }))

export function reportTables(o: {
  subject: string
  reports: Readonly<Record<string, Report>>
  places: Account['places']
  tables: Account['tables']
  /** A request the unused columns read would send. */
  columnsRequest: (input: AccountTable['input']) => ProviderRequest
  pages: number
}): ConnectorTables {
  // The kit requires this read of an account's tables and calls it only for discovered columns:
  // these are declared, so it is never sent.
  const columns = defineOperation({
    id: 'colunas',
    class: 'read',
    subject: o.subject,
    idempotent: true,
    summary: {
      'pt-BR': 'Não é usada: as colunas destas tabelas são fixas.',
      en: "Not used: these tables' columns are fixed.",
    },
    label: { 'pt-BR': 'Colunas', en: 'Columns' },
    input: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    output: NoColumns,
    answer: (answer) => googleRead(answer, NoColumns),
    probe: () => null,
    request: (input) => o.columnsRequest(input),
  })

  function declare({
    id,
    name,
    input,
  }: Pick<AccountTable, 'id' | 'name' | 'input'>): TableDeclaration {
    const named = z.enum(Object.keys(o.reports)).parse(id.slice(0, id.lastIndexOf('_')))
    const report = o.reports[named]
    if (report === undefined) throw new Error(`${id} names no report`)
    const [table] = defineTables({
      declared: [
        {
          name: id,
          label: { 'pt-BR': name, en: name },
          description: report.description,
          group: o.subject,
          source: { kind: 'OPERATION', operation: report.operation, input, id },
          key: report.key,
          mode: { kind: 'FULL' },
          deletes: { kind: 'WHOLE_READ' },
          history: false,
          columns: { kind: 'DECLARED', columns: report.columns },
        },
      ],
    }).declared
    if (table === undefined) throw new Error(`${id} declares no table`)
    return table
  }

  return defineTables({
    declared: [],
    account: { places: o.places, tables: o.tables, columns, pages: o.pages, declare },
  })
}
