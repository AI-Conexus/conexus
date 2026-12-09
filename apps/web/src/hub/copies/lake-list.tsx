import type { CompanyId, ConnectionId, LakeTableSummary } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { count } from '../../platform/dates.ts'
import type { FramedColumn } from '../../ui/table.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../ui/table.tsx'
import { useIsMobile } from '../../ui/use-mobile.ts'
import type { Named } from '../connectors/public.ts'
import {
  intervalText,
  labelOf,
  ownView,
  RunBadge,
  runFailureText,
  useLakeCopyRuns,
} from '../connectors/public.ts'
import { endedText } from './lake-state.tsx'
import { LAKE_LIST_COLUMNS, NO_VALUE } from './text.ts'

const COLUMNS: FramedColumn[] = [
  { name: LAKE_LIST_COLUMNS[0] },
  { name: LAKE_LIST_COLUMNS[1], leavesOnPhone: true, width: 'lg:w-52' },
  { name: LAKE_LIST_COLUMNS[2], leavesOnPhone: true, width: 'lg:w-28' },
  { name: LAKE_LIST_COLUMNS[3], leavesOnPhone: true, width: 'lg:w-28' },
]

function rowsText(rows: number | null): string {
  return rows === null ? NO_VALUE : count(rows)
}

/** A table with the last round as it lived it, and the tables whose labels the round's sentence names. */
type Shown = Readonly<{ table: LakeTableSummary; tables: readonly Named[] }>

/** The table's label first, as a link to its page; under it its name in the lake and where it came from. */
function Label(props: { companyId: CompanyId; shown: Shown; system: string }) {
  const { system } = props
  const { table, tables } = props.shown
  const phone = useIsMobile()
  const failed = table.lastRun?.outcome === 'ERROR' ? table.lastRun : null
  return (
    <span className="flex min-w-0 flex-col gap-xs">
      <span className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <Link
          to="/companies/$companyId/data/lake/$tableId"
          params={{ companyId: props.companyId, tableId: table.id }}
          className="font-medium underline-offset-2 hover:underline"
        >
          {table.label}
        </Link>
        {phone && <RunBadge run={table.lastRun} />}
      </span>
      <span className="wrap-anywhere font-mono text-fact text-text-2">
        {table.name} · {system} · {table.source}
      </span>
      {failed !== null && (
        <span className="text-text-2">
          {runFailureText(failed, system, { label: labelOf(failed, tables) })}
        </span>
      )}
      {phone && (
        <span className="text-text-2 tabular-nums">
          {table.lastRun?.outcome === 'RUNNING'
            ? `${rowsText(table.rows)} linhas no lago`
            : `${endedText(table.lastRun)} · ${rowsText(table.rows)} linhas`}
        </span>
      )}
    </span>
  )
}

function Row(props: { companyId: CompanyId; shown: Shown; system: string }) {
  const { table } = props.shown
  const phone = useIsMobile()
  return (
    <TableRow>
      <TableCell className="whitespace-normal px-sm">
        <Label {...props} />
      </TableCell>
      {!phone && (
        <>
          <TableCell className="px-sm">
            <span className="flex flex-wrap items-center gap-sm">
              <RunBadge run={table.lastRun} />
              {table.lastRun?.outcome !== 'RUNNING' && (
                <span className="text-text-2 tabular-nums">{endedText(table.lastRun)}</span>
              )}
            </span>
          </TableCell>
          <TableCell className="px-sm">
            <span className="tabular-nums">{rowsText(table.rows)}</span>
          </TableCell>
          <TableCell className="px-sm">
            <span className="tabular-nums">{intervalText(table.interval)}</span>
          </TableCell>
        </>
      )}
    </TableRow>
  )
}

/** The lake's tables of one connection in Dados: the label first, the name in the lake and the origin under it. */
export function LakeList(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  tables: readonly LakeTableSummary[]
  system: string
  name: string
}) {
  const failed = props.tables.some(({ lastRun }) => lastRun?.outcome === 'ERROR')
  const rounds = useLakeCopyRuns(props.companyId, props.connectionId, failed)
  return (
    <FramedTable aria-label={props.name} columns={COLUMNS} showHeader>
      <TableBody>
        {props.tables.map((table) => {
          const { run, tables } = ownView(table.lastRun, rounds.data, table)
          return (
            <Row
              key={table.id}
              companyId={props.companyId}
              shown={{ table: { ...table, lastRun: run }, tables }}
              system={props.system}
            />
          )
        })}
      </TableBody>
    </FramedTable>
  )
}
