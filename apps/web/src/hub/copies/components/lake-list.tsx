import type { CompanyId, LakeTableSummary } from '@conexus/hub-api'
import { useParams, useRouter } from '@tanstack/react-router'
import type { LayerColumn } from '../../../components/layer-list.tsx'
import { LayerList, RowLink } from '../../../components/layer-list.tsx'
import { Empty } from '../../../components/states.tsx'
import { count } from '../../../platform/dates.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { MissingBadge, RunBadge } from '../../connectors/components/run-badge.tsx'
import {
  intervalText,
  labelOf,
  missingText,
  runFailureText,
} from '../../connectors/utils/lake-run-sentences.ts'
import { lakeListColumns, NO_VALUE } from '../utils/copied-table-sentences.ts'
import { endedText } from './lake-state.tsx'

const SEPARATOR = ' · '

function rowsText(rows: number | null): string {
  return rows === null ? NO_VALUE : count(rows)
}

function State({ table }: { table: LakeTableSummary }) {
  return table.missing === null ? <RunBadge run={table.lastRun} /> : <MissingBadge />
}

/** The table's label first, as a link to its page; under it its name in the lake and where it came from. */
function Label(props: {
  table: LakeTableSummary
  tables: readonly LakeTableSummary[]
  system: string
}) {
  const { table, system } = props
  const phone = useIsMobile()
  const run = table.missing === null ? table.lastRun : null
  const failed = run?.outcome === 'ERROR' ? run : null
  return (
    <span className="flex min-w-0 flex-col gap-xs">
      <span className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <RowLink className="font-medium">{textOf(table.label)}</RowLink>
        {phone && <State table={table} />}
      </span>
      <span className="wrap-anywhere font-mono text-fact text-text-2">
        {[sqlNameOf('bronze', table.name), system, table.source].join(SEPARATOR)}
      </span>
      {table.missing !== null && (
        <span className="text-text-2">{missingText(table.missing, table, system)}</span>
      )}
      {failed !== null && (
        <span className="text-text-2">
          {runFailureText(failed, system, { label: labelOf(failed, props.tables) })}
        </span>
      )}
      {phone && (
        <span className="text-text-2 tabular-nums">
          {table.missing !== null || table.lastRun?.outcome === 'RUNNING'
            ? i18n.t('copies:list.rowsInLake', { rows: rowsText(table.rows) })
            : i18n.t('copies:list.endedRows', {
                ended: endedText(table.lastRun),
                rows: rowsText(table.rows),
              })}
        </span>
      )}
    </span>
  )
}

function columnsOf(
  tables: readonly LakeTableSummary[],
  system: string,
): readonly LayerColumn<LakeTableSummary>[] {
  const [table, run, rows, interval] = lakeListColumns()
  return [
    {
      id: table,
      header: table,
      cell: (one) => <Label table={one} tables={tables} system={system} />,
    },
    {
      id: run,
      header: run,
      leavesOnPhone: true,
      width: 'lg:w-52',
      cell: (one) => (
        <span className="flex flex-wrap items-center gap-sm">
          <State table={one} />
          {one.missing === null && one.lastRun?.outcome !== 'RUNNING' && (
            <span className="text-text-2 tabular-nums">{endedText(one.lastRun)}</span>
          )}
        </span>
      ),
    },
    {
      id: rows,
      header: rows,
      leavesOnPhone: true,
      width: 'lg:w-28',
      cell: (one) => <span className="tabular-nums">{rowsText(one.rows)}</span>,
    },
    {
      id: interval,
      header: interval,
      leavesOnPhone: true,
      width: 'lg:w-28',
      cell: (one) => <span className="tabular-nums">{intervalText(one.interval)}</span>,
    },
  ]
}

/** The lake's tables of one connection in Dados: the label first, the name in the lake and the origin under it. */
export function LakeList(props: {
  companyId: CompanyId
  tables: readonly LakeTableSummary[]
  system: string
  name: string
}) {
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  return (
    <LayerList
      label={props.name}
      rows={props.tables}
      columns={columnsOf(props.tables, props.system)}
      rowKey={(table) => table.id}
      rowHref={(table) =>
        router.buildLocation({
          to: '/$company/data/$layer/$table',
          params: { company, layer: 'bronze', table: table.name },
        }).href
      }
      empty={<Empty>{i18n.t('copies:noTableCopied')}</Empty>}
    />
  )
}
