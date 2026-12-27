import type { CompanyId, LakeRun, LakeTableId, LocalizedText } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { ChevronDownIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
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
import { count, lengthText } from '../../../lib/dates.ts'
import { useIsMobile } from '../../../lib/use-mobile.ts'
import { RunBadge } from '../../connectors/components/run-badge.tsx'
import { nativeText } from '../../connectors/utils/connection-sentences.ts'
import {
  labelOf,
  lakeAnswerText,
  stoppedRunText,
} from '../../connectors/utils/lake-run-sentences.ts'
import { lakeTableRunsQuery } from '../api/lake-queries.ts'
import {
  cpuPeakText,
  machineSizeText,
  memoryPeakText,
  NO_VALUE,
  runColumns,
  runKindText,
  systemAnswered,
  wholeRoundText,
} from '../utils/copied-table-sentences.ts'
import { whenText } from './lake-state.tsx'

type Ended = Exclude<LakeRun, { outcome: 'RUNNING' }>

/** What the machine spent in the round, said for the round and never for one table; a round that was not measured says so. */
/** The table the page shows: its label names it in a round that stopped on it. */
type Named = Readonly<{ name: string; label: LocalizedText }>

/** What a round that ended with an error says: the sentence of its code, where it stopped, and the system's own answer. */
export function Failed(props: {
  run: Extract<LakeRun, { outcome: 'ERROR' }>
  system: string
  /** The connection's tables, whose labels name the one the round stopped on. */
  tables: readonly Readonly<{ name: string; label: LocalizedText }>[]
}) {
  const { run } = props
  const lake = lakeAnswerText(run)
  return (
    <span role="alert" className="flex flex-col gap-xs">
      <span className="text-danger-text">
        {stoppedRunText(run, props.system, { label: labelOf(run, props.tables) })}
      </span>
      {run.system !== null && systemAnswered(run.code) && (
        <span className="text-text-2">{nativeText(run.system, props.system)}</span>
      )}
      {lake !== null && <span className="text-text-2">{lake}</span>}
    </span>
  )
}

function MachineBody(props: { run: Ended; tables: number | null }) {
  const { t } = useTranslation('copies')
  const { machine } = props.run
  if (machine === null) return <p className="text-text-2">{t('machine.none')}</p>
  return (
    <div className="flex flex-col gap-sm">
      <dl className="flex flex-col">
        <Fact label={t('machine.size')}>{machineSizeText(machine)}</Fact>
        <Fact label={t('machine.length')}>
          {lengthText(props.run.startedAt, props.run.endedAt)}
        </Fact>
        <Fact label={t('machine.memory')}>{memoryPeakText(machine)}</Fact>
        <Fact label={t('machine.cpu')}>{cpuPeakText(machine)}</Fact>
      </dl>
      <p className="text-text-2">{wholeRoundText(props.tables)}</p>
    </div>
  )
}

function Machine(props: { run: Ended; tables: number | null }) {
  const { t } = useTranslation('copies')
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group -ml-2.5" />}>
        <ChevronDownIcon aria-hidden="true" className="group-data-[panel-open]:rotate-180" />
        {t('machine.title')}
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
  const { t } = useTranslation('copies')
  const { run } = props
  const phone = useIsMobile()
  const detail = run.outcome === 'RUNNING' ? null : run
  return (
    <>
      <TableRow>
        <TableCell className="whitespace-normal px-sm">
          <span className="flex flex-col gap-xs">
            <span className="tabular-nums">{whenText(run.startedAt)}</span>
            {phone && (
              <>
                <span className="text-text-2 tabular-nums">
                  {detail === null ? '' : `${kindOf(run)} · `}
                  {t('runs.phoneRows', {
                    rows: readOf(run),
                    length: lengthOf(run, props.readAt),
                  })}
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
            colSpan={phone ? 1 : runColumns().length}
            className="whitespace-normal px-sm pt-xs"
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
  const { t } = useTranslation('copies')
  const runs = useQuery(lakeTableRunsQuery(props.companyId, props.table.id, props.running))
  if (runs.isPending) return <Skeleton className="h-24 w-full" />
  if (runs.isError)
    return <ReadFailure text={t('runs.failed')} onRetry={() => void runs.refetch()} />
  if (runs.data.length === 0) return <Empty>{t('runs.never')}</Empty>
  return (
    <FramedTable
      aria-label={t('runs.label')}
      columns={[
        { name: runColumns()[0] },
        { name: runColumns()[1], leavesOnPhone: true, width: 'lg:w-56' },
        { name: runColumns()[2], leavesOnPhone: true, width: 'lg:w-32' },
        { name: runColumns()[3], leavesOnPhone: true, width: 'lg:w-28' },
        { name: runColumns()[4], leavesOnPhone: true, width: 'lg:w-52' },
      ]}
      showHeader
      className="lg:@max-3xl:table-auto"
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
