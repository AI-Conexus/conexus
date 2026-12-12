import type {
  CompanyId,
  LakeLayer,
  LakeTableName,
  LakeTableSummary,
  TreatedTable,
} from '@conexus/hub-api'
import type { ReactNode } from 'react'
import type { LayerColumn } from '../../../components/layer-list.tsx'
import { RowLink } from '../../../components/layer-list.tsx'
import { count } from '../../../platform/dates.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { Approve } from '../../treatment/components/approve.tsx'
import { isBad, rowText } from '../../treatment/utils/quality-sentences.ts'
import { proposalLine } from '../../treatment/utils/run-sentences.ts'
import type { TableFreshness } from '../utils/freshness.ts'
import { freshnessText } from '../utils/freshness.ts'
import type { LayerFolders } from './layer-folders.tsx'

/** A table of a lake layer as the catalog lists it: the same row for Bronze, Prata and Ouro. */
export type CatalogRow = {
  name: LakeTableName
  label: string
  description: string
  freshness: TableFreshness
  rows: number | null
  connectionId: string | null
  /** What the last treatment run left, when the table is treated: its rows and hour, or why it failed. */
  note: { text: string; bad: boolean } | null
  /** The treatment behind a Ouro row, whose proposal waits for the yes until the Tratamentos page takes it. */
  model: Extract<TreatedTable, { layer: 'gold' }> | null
}

function bronzeRow(table: LakeTableSummary): CatalogRow {
  return {
    name: table.name,
    label: textOf(table.label),
    description: '',
    freshness: { kind: 'bronze', lastRun: table.lastRun },
    rows: table.rows,
    connectionId: table.connection.id,
    note: null,
    model: null,
  }
}

function treatedRow(table: TreatedTable, all: readonly TreatedTable[]): CatalogRow {
  return {
    name: table.name,
    label: table.layer === 'silver' ? textOf(table.label) : sqlNameOf('gold', table.name),
    description: table.layer === 'silver' ? textOf(table.description) : table.description,
    freshness: { kind: table.layer, lastRun: table.lastRun, lastBuiltAt: table.lastBuiltAt },
    rows: table.lastRun?.status === 'BUILT' ? table.lastRun.rows : null,
    connectionId: null,
    note: { text: rowText(table, all), bad: isBad(table) },
    model: table.layer === 'gold' ? table : null,
  }
}

export function isFailed(row: CatalogRow): boolean {
  const { freshness } = row
  return freshness.kind === 'bronze'
    ? freshness.lastRun?.outcome === 'ERROR'
    : freshness.lastRun?.status === 'FAILED'
}

export function columnsOf(
  companyId: CompanyId,
  layer: LakeLayer,
  menu: ((name: LakeTableName) => ReactNode) | null,
): readonly LayerColumn<CatalogRow>[] {
  const columns: LayerColumn<CatalogRow>[] = [
    {
      id: 'name',
      header: i18n.t('copies:layerPage.name'),
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-xs">
          <RowLink className="w-fit font-medium">{row.label}</RowLink>
          {row.note !== null && row.note.text !== '' && (
            <span className={row.note.bad ? 'text-danger-text' : 'text-text-2 tabular-nums'}>
              {row.note.text}
            </span>
          )}
          {row.model?.proposal != null && (
            <span className="text-text-2">{proposalLine(row.model.proposal.number)}</span>
          )}
          {row.label !== sqlNameOf(layer, row.name) && (
            <span className="wrap-anywhere font-mono text-fact text-text-2">
              {sqlNameOf(layer, row.name)}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'description',
      header: i18n.t('copies:layerPage.description'),
      leavesOnPhone: true,
      cell: (row) => <span className="break-words text-text-2">{row.description}</span>,
    },
    {
      id: 'freshness',
      header: i18n.t('copies:layerPage.freshness'),
      width: 'lg:w-64',
      cell: (row) => (
        <span className={isFailed(row) ? 'text-danger-text' : 'text-text-2'}>
          {freshnessText(row.freshness)}
        </span>
      ),
    },
    {
      id: 'rows',
      header: i18n.t('copies:layerPage.rows'),
      width: 'lg:w-28',
      align: 'right',
      leavesOnPhone: true,
      cell: (row) => (
        <span className="tabular-nums">{row.rows === null ? '' : count(row.rows)}</span>
      ),
    },
  ]
  if (layer === 'gold') {
    columns.push({
      id: 'approval',
      header: null,
      leavesOnPhone: true,
      width: 'lg:w-52',
      align: 'right',
      cell: (row) =>
        row.model?.proposal == null ? null : (
          <Approve
            companyId={companyId}
            modelId={row.model.id}
            name={row.model.name}
            proposal={row.model.proposal}
          />
        ),
    })
  }
  if (menu !== null) {
    columns.push({
      id: 'move',
      header: null,
      width: 'lg:w-16',
      align: 'right',
      cell: (row) => menu(row.name),
    })
  }
  return columns
}

/** The table rows of the layer, and the data that says what is behind them, once its folders are read. */
export function useLayerRows(companyId: CompanyId, layer: LakeLayer, folders: LayerFolders) {
  const treated = useTreatedTables(companyId, layer !== 'bronze')
  if (layer === 'bronze') {
    return {
      status: 'ok' as const,
      rows: (folders.status === 'ok' ? (folders.sources?.tables ?? []) : []).map(bronzeRow),
      treated: null,
    }
  }
  if (treated.isPending) return { status: 'pending' as const }
  if (treated.isError) return { status: 'error' as const, retry: () => void treated.refetch() }
  return {
    status: 'ok' as const,
    rows: treated.data.tables
      .filter((table) => table.layer === layer)
      .map((table) => treatedRow(table, treated.data.tables)),
    treated: treated.data,
  }
}
