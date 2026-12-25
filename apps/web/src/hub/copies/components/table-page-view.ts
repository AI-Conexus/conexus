import type {
  Connection,
  ConnectionId,
  ConnectionSlug,
  LakeLayer,
  LakeTableName,
  LakeTableSummary,
  LakeTableView,
  LocalizedText,
  TableRef,
  TreatedTable,
} from '@conexus/hub-api'
import type { TableFreshness } from '../../../platform/freshness.ts'
import { freshnessOf } from '../../../platform/freshness.ts'
import { textOf } from '../../../platform/i18n.ts'
import { levelName, sqlNameOf } from '../../../platform/lake-folders.ts'
import type { Place } from '../../access/utils/reach.ts'
import type { Notice } from '../../treatment/utils/quality-sentences.ts'

type TableColumn = {
  name: string
  type: string | null
  description: string | null
}

/** One table of any layer, as the page reads it: its own read, and the lists for who administers. */
export type TableView = {
  layer: LakeLayer
  name: LakeTableName
  sqlName: string
  label: string | null
  description: string
  columns: readonly TableColumn[]
  total: number | null
  /** The bytes of the table's current files; null before a round read them. */
  bytes: number | null
  /** When the table was created and by whom; null when not recorded. */
  created: LakeTableView['created']
  freshness: TableFreshness
  failed: boolean
  /** When the table's data was last written, as its own read says; null when nothing wrote it. */
  writtenAt: string | null
  /** The tables built from this one; null when the person does not read the treatments, so it is not known. */
  readBy: readonly TableRef[] | null
  from: readonly TableRef[]
  generatedBy: string | null
  proposal: { number: number; name: string } | null
  /** The treated table's failure or hold; null for a Bronze table and for one the last run swapped. */
  notice: Notice | null
  bronze: LakeTableSummary | null
  treated: TreatedTable | null
  system: string | null
  /** A copy's connection, whose state says what a failure of it asks; null for a treated table. */
  connection: Connection | null
  /** Null until the list that holds the table's id is read. */
  place: Place | null
  named: readonly LakeTableSummary[]
  tablesInRound: number | null
}

/**
 * Who reads a Bronze table: the Prata table treated from it (the same table id) and each Ouro
 * treatment whose version in use, or waiting, reads it.
 */
export function bronzeReaders(
  table: LakeTableSummary,
  treated: readonly TreatedTable[],
): readonly TableRef[] {
  return treated.flatMap((one): TableRef[] => {
    if (one.layer === 'silver')
      return one.id === table.id ? [{ layer: 'silver', table: one.name }] : []
    const shown = one.active ?? one.proposal
    const reads = shown?.inputs.some(
      (input) => input.layer === 'bronze' && input.table === table.name,
    )
    return reads === true ? [{ layer: 'gold', table: one.name }] : []
  })
}

/** A type or a description as the one-table read says it, in the person's language. */
function said(text: LocalizedText | string | null): string | null {
  if (text === null || typeof text === 'string') return text
  return textOf(text)
}

/** What the lists add to a table: everything but when it was written, which only its own read says. */
export type ListedView = Omit<TableView, 'writtenAt'>

/** The page's view of a table from its own read alone: nothing of the lists that hold its copy or its treatment. */
export function factsView(table: LakeTableView): TableView {
  const { layer, name, freshness } = table
  return {
    layer,
    name,
    sqlName: sqlNameOf(layer, name),
    label: table.label === null ? levelName(name) : textOf(table.label),
    description: said(table.description) ?? '',
    columns: table.columns.map((column) => ({
      name: column.name,
      type: said(column.type),
      description: said(column.description),
    })),
    total: table.rows,
    bytes: table.bytes,
    created: table.created,
    freshness: freshnessOf(table),
    failed:
      (freshness.kind === 'COPY' && freshness.run.outcome === 'ERROR') ||
      (freshness.kind === 'BUILD' && freshness.state === 'FAILED'),
    writtenAt: table.writtenAt,
    readBy: null,
    from: [],
    generatedBy: null,
    proposal: null,
    notice: null,
    bronze: null,
    treated: null,
    system: null,
    connection: null,
    place: null,
    named: [],
    tablesInRound: null,
  }
}
