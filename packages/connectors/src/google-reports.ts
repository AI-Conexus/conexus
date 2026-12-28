// The account tables of a Google connector whose tables are fixed reports of each place (a site, a
// property): a table is one report of one place. A file beside `google.ts`, never a folder.
import type {
  AccountTable,
  ConnectorTables,
  DeclaredColumn,
  LocalizedText,
  ProviderRequest,
  TableColumnType,
  TableDeclaration,
} from '@conexus/connector-sdk'
import { defineOperation, defineTables, SourceTable } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from './google.ts'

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
