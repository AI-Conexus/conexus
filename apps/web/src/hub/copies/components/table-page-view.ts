import type {
  ConnectionId,
  ConnectionSlug,
  LakeLayer,
  LakeTableName,
  LakeTableSummary,
  TableRef,
  TreatedTable,
} from '@conexus/hub-api'
import type { TableFreshness } from '../../../platform/freshness.ts'
import type { Place } from '../../access/utils/reach.ts'
import type { Notice } from '../../treatment/utils/quality-sentences.ts'

type TableColumn = {
  name: string
  type: string | null
  description: string | null
}

/** One table of any layer, as the page reads it from the list that holds it. */
export type TableView = {
  layer: LakeLayer
  name: LakeTableName
  sqlName: string
  label: string | null
  description: string
  columns: readonly TableColumn[]
  total: number | null
  freshness: TableFreshness
  failed: boolean
  /** When a run last wrote the table; null when none did, or the list does not tell. */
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
  connectionAddress: ConnectionSlug | ConnectionId | null
  place: Place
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
