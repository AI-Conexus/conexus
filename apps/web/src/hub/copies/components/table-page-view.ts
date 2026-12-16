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
  readBy: readonly TableRef[]
  from: readonly TableRef[]
  generatedBy: string | null
  proposal: { number: number; name: string } | null
  partial: string | null
  bronze: LakeTableSummary | null
  treated: TreatedTable | null
  system: string | null
  connectionAddress: ConnectionSlug | ConnectionId | null
  place: Place
  named: readonly LakeTableSummary[]
  tablesInRound: number | null
}
