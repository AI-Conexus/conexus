import type {
  CompanyId,
  LakeCatalogTable,
  LakeLayer,
  LakeTableName,
  MovedTableId,
  TreatedTable,
} from '@conexus/contracts'
import { TableIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { LayerColumn } from '../../../components/layer-list.tsx'
import { RowLink } from '../../../components/layer-list.tsx'
import { cn } from '../../../platform/cn.ts'
import { count } from '../../../platform/dates.ts'
import type { TableFreshness } from '../../../platform/freshness.ts'
import { freshnessOf, freshnessText } from '../../../platform/freshness.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useTreatedTables } from '../../transformation/api/queries.ts'
import { isBad, rowText } from '../../transformation/utils/quality-sentences.ts'
import { proposalLine } from '../../transformation/utils/run-sentences.ts'
import { useLakeCatalog } from '../hooks/use-lake-catalog.ts'
import { useMay } from '../utils/member.ts'

/** A table of a lake layer as the catalog lists it: the same row for Bronze, Prata and Ouro. */
export type CatalogRow = {
  name: LakeTableName
  label: string
  description: string
  freshness: TableFreshness
  rows: number | null
  connectionId: string | null
  /** The identity a move names the table by; null where the person reads no treatment, and in Bronze. */
  tableId: MovedTableId | null
  /** What the last treatment run left, when the table is treated: its rows and hour, or why it failed. */
  note: { text: string; bad: boolean } | null
  /** The treatment behind a Ouro row, whose waiting proposal the row names. */
  model: Extract<TreatedTable, { layer: 'gold' }> | null
}

/** What a catalog row says of its table; the treatment adds its note for who reads it. */
function rowOf(
  table: LakeCatalogTable,
  treated: TreatedTable | undefined,
  all: readonly TreatedTable[],
): CatalogRow {
  const { layer, name, label, description } = table
  return {
    name,
    label: label === null ? sqlNameOf(layer, name) : textOf(label),
    description: typeof description === 'string' ? description : textOf(description),
    freshness: freshnessOf(table),
    rows: table.rows,
    connectionId: table.connection?.id ?? null,
    tableId: treated?.id ?? null,
    note: treated === undefined ? null : { text: rowText(treated, all), bad: isBad(treated) },
    model: treated?.layer === 'gold' ? treated : null,
  }
}

export function isFailed(row: CatalogRow): boolean {
  const { freshness } = row
  return freshness.kind === 'bronze'
    ? freshness.lastRun?.outcome === 'ERROR'
    : freshness.lastRun?.status === 'FAILED'
}

export function columnsOf(
  layer: LakeLayer,
  menu: ((name: LakeTableName) => ReactNode) | null,
): readonly LayerColumn<CatalogRow>[] {
  const columns: LayerColumn<CatalogRow>[] = [
    {
      id: 'name',
      header: i18n.t('copies:layerPage.name'),
      folder: 'name',
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-md">
          <span className="grid size-6 shrink-0 place-items-center text-text-2">
            <TableIcon aria-hidden="true" className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-xs">
            <RowLink
              className={cn(
                'w-fit',
                row.label === sqlNameOf(layer, row.name)
                  ? 'wrap-anywhere font-mono text-fact'
                  : 'font-medium',
              )}
            >
              {row.label}
            </RowLink>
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
      width: 'lg:w-40',
      folder: 'count',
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
  if (menu !== null) {
    columns.push({
      id: 'move',
      header: null,
      width: 'lg:w-14',
      align: 'right',
      cell: (row) => menu(row.name),
    })
  }
  return columns
}

/**
 * The table rows of the layer: the catalog's tables, and, for who reads the treatments, what each
 * treatment says of its own.
 */
export function useLayerRows(companyId: CompanyId, layer: LakeLayer) {
  const may = useMay()
  const reads = layer !== 'bronze' && may.proposeTreatment
  const catalog = useLakeCatalog(companyId)
  const treated = useTreatedTables(companyId, reads)
  if (catalog.isPending || (reads && treated.isPending)) return { status: 'pending' as const }
  if (catalog.isError) return { status: 'error' as const, retry: () => void catalog.refetch() }
  if (reads && treated.isError)
    return { status: 'error' as const, retry: () => void treated.refetch() }
  const all = treated.data?.tables ?? []
  return {
    status: 'ok' as const,
    rows: catalog.data.tables
      .filter((table) => table.layer === layer)
      .map((table) =>
        rowOf(
          table,
          all.find((each) => each.layer === layer && each.name === table.name),
          all,
        ),
      ),
    treated: reads ? (treated.data ?? null) : null,
  }
}
