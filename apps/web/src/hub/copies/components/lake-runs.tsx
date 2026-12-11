import type { CompanyId, LakeRun, LakeTableId, LocalizedText } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { ChevronDownIcon } from 'lucide-react'
import { Fact } from '../../../components/fact.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { count, lengthText } from '../../../platform/dates.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { RunBadge } from '../../connectors/components/run-badge.tsx'
import { lakeTableRunsQuery } from '../api/lake-queries.ts'
import {
  cpuPeakText,
  MACHINE,
  MACHINE_CPU,
  MACHINE_LENGTH,
  MACHINE_MEMORY,
  MACHINE_SIZE,
  machineSizeText,
  memoryPeakText,
  NEVER_RAN,
  NO_MACHINE,
  NO_VALUE,
  RUN_COLUMNS,
  RUN_COLUMNS_LABEL,
  RUNS_FAILED,
  runKindText,
  wholeRoundText,
} from '../text.ts'
import { whenText } from './lake-state.tsx'
import { Failed } from './lake-tabs.tsx'

type Ended = Exclude<LakeRun, { outcome: 'RUNNING' }>

/** What the machine spent in the round, said for the round and never for one table; a round that was not measured says so. */
/** The table the page shows: its label names it in a round that stopped on it. */
type Named = Readonly<{ name: string; label: LocalizedText }>

function MachineBody(props: { run: Ended; tables: number | null }) {
  const { machine } = props.run
  if (machine === null) return <p className="text-text-2">{NO_MACHINE}</p>
  return (
    <div className="flex flex-col gap-sm">
      <dl className="flex flex-col">
        <Fact label={MACHINE_SIZE}>{machineSizeText(machine)}</Fact>
        <Fact label={MACHINE_LENGTH}>{lengthText(props.run.startedAt, props.run.endedAt)}</Fact>
        <Fact label={MACHINE_MEMORY}>{memoryPeakText(machine)}</Fact>
        <Fact label={MACHINE_CPU}>{cpuPeakText(machine)}</Fact>
      </dl>
      <p className="text-text-2">{wholeRoundText(props.tables)}</p>
    </div>
  )
}

function Machine(props: { run: Ended; tables: number | null }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group -ml-2.5" />}>
        <ChevronDownIcon aria-hidden="true" className="group-data-[panel-open]:rotate-180" />
        {MACHINE}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="pt-sm">
          <MachineBody run={props.run} tables={props.tables} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** An open round's length is the one it had when the screen last read it. */
function lengthOf(run: LakeRun, readAt: number): string {
  const end = run.outcome === 'RUNNING' ? new Date(readAt).toISOString() : run.endedAt
  return lengthText(run.startedAt, end)
}

function kindOf(run: LakeRun): string {
  return run.outcome === 'RUNNING' ? NO_VALUE : runKindText(run)
}

function readOf(run: LakeRun): string {
  if (run.outcome !== 'RUNNING') return count(run.read)
  return run.progress === null ? NO_VALUE : count(run.progress.read)
}

function RunRows(props: {
  run: LakeRun
  readAt: number
  system: string
  tables: number | null
  named: readonly Named[]
}) {
  const { run } = props
  const phone = useIsMobile()
  const detail = run.outcome === 'RUNNING' ? null : run
  return (
    <>
      <TableRow className="border-b-0">
        <TableCell className="whitespace-normal px-sm">
          <span className="flex flex-col gap-xs">
            <span className="tabular-nums">{whenText(run.startedAt)}</span>
            {phone && (
              <>
                <span className="text-text-2 tabular-nums">
                  {detail === null ? '' : `${kindOf(run)} · `}
                  {readOf(run)} linhas · {lengthOf(run, props.readAt)}
                </span>
                <span>
                  <RunBadge run={run} />
                </span>
              </>
            )}
          </span>
        </TableCell>
        {!phone && (
          <>
            <TableCell className="whitespace-normal px-sm">
              <span className="text-text-2">{kindOf(run)}</span>
            </TableCell>
            <TableCell className="px-sm">
              <span className="tabular-nums">{readOf(run)}</span>
            </TableCell>
            <TableCell className="px-sm">
              <span className="tabular-nums">{lengthOf(run, props.readAt)}</span>
            </TableCell>
            <TableCell className="px-sm">
              <RunBadge run={run} />
            </TableCell>
          </>
        )}
      </TableRow>
      {detail !== null && (
        <TableRow>
          <TableCell
            colSpan={phone ? 1 : RUN_COLUMNS.length}
            className="whitespace-normal px-sm pt-0"
          >
            {detail.outcome === 'ERROR' && (
              <Failed run={detail} system={props.system} tables={props.named} />
            )}
            <div className="mt-sm">
              <Machine run={detail} tables={props.tables} />
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

/** The rounds of the copy that carried the table, newest first as the Hub sends them. */
export function Runs(props: {
  companyId: CompanyId
  table: Named & Readonly<{ id: LakeTableId }>
  /** The connection's tables, whose labels the sentence of a round names. */
  named: readonly Named[]
  system: string
  tables: number | null
  running: boolean
}) {
  const runs = useQuery(lakeTableRunsQuery(props.companyId, props.table.id, props.running))
  if (runs.isPending) return <Skeleton className="h-24 w-full" />
  if (runs.isError) return <ReadFailure text={RUNS_FAILED} onRetry={() => void runs.refetch()} />
  if (runs.data.length === 0) return <Empty>{NEVER_RAN}</Empty>
  return (
    <FramedTable
      aria-label={RUN_COLUMNS_LABEL}
      columns={[
        { name: RUN_COLUMNS[0] },
        { name: RUN_COLUMNS[1], leavesOnPhone: true, width: 'lg:w-56' },
        { name: RUN_COLUMNS[2], leavesOnPhone: true, width: 'lg:w-32' },
        { name: RUN_COLUMNS[3], leavesOnPhone: true, width: 'lg:w-28' },
        { name: RUN_COLUMNS[4], leavesOnPhone: true, width: 'lg:w-52' },
      ]}
      showHeader
    >
      <TableBody>
        {runs.data.map((run) => (
          <RunRows
            key={run.id}
            run={run}
            readAt={runs.dataUpdatedAt}
            system={props.system}
            tables={props.tables}
            named={props.named}
          />
        ))}
      </TableBody>
    </FramedTable>
  )
}
