import type { CompanyId, ConnectionId, LakeCopyRun, LakeCopyRunTable } from '@conexus/contracts'
import { ChevronDownIcon, TriangleAlertIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import {
  FramedTable,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/table.tsx'
import { cn } from '../../../lib/cn.ts'
import { clockOf, count, dayMonthAndHour, lengthText } from '../../../lib/dates.ts'
import { sentenceOf } from '../../../lib/hub.ts'
import { textOf } from '../../../lib/i18n.ts'
import { useIsMobile } from '../../../lib/use-mobile.ts'
import { useLakeCopyRuns } from '../api/lake-queries.ts'
import {
  attemptText,
  labelOf,
  runFailureText,
  stoppedRunText,
  totalsText,
} from '../utils/lake-run-sentences.ts'
import {
  NO_VALUE,
  phoneCountsText,
  runsColumns,
  runTableColumns,
  tableStateText,
} from '../utils/lake-sentences.ts'
import { RunBadge } from './run-badge.tsx'

/** A span from its start; one still going is as long as when the screen last read it. */
function spanText(startedAt: string | null, endedAt: string | null, readAt: number | null) {
  if (startedAt === null) return NO_VALUE
  const end = endedAt ?? (readAt === null ? null : new Date(readAt).toISOString())
  return end === null ? NO_VALUE : lengthText(startedAt, end)
}

function rowsText(read: number | null): string {
  return read === null ? NO_VALUE : count(read)
}

/** The rows a round read: its own count once closed, and the sum of what its tables said while open. */
function readOfRound({ run, tables }: LakeCopyRun): number | null {
  // With no table the viewer reads, the close's sum is 0, which is not what the round read.
  if (run.outcome !== 'RUNNING') return tables === null || tables.length === 0 ? null : run.read
  const said = tables?.flatMap((table) => (table.read === null ? [] : [table.read])) ?? []
  return said.length === 0 ? null : said.reduce((sum, read) => sum + read, 0)
}

function State({ state, open }: { state: LakeCopyRunTable['state']; open: boolean }) {
  const text = tableStateText(state, open)
  if (state === null && !open) return <span className="text-text-2">{text}</span>
  return <Badge tone={state === 'FAILED' ? 'danger' : 'neutral'}>{text}</Badge>
}

function Totals(props: { totals: NonNullable<LakeCopyRunTable['totals']>; system: string }) {
  const { text, warning } = totalsText(props.totals, props.system)
  if (!warning) return <span className="text-text-2 tabular-nums">{text}</span>
  return (
    <span className="flex gap-xs text-warning-text tabular-nums">
      <TriangleAlertIcon className="size-4 shrink-0" aria-hidden="true" />
      {text}
    </span>
  )
}

function TableLine(props: {
  table: LakeCopyRunTable
  /** When the open round was last read; null once closed. */
  readAt: number | null
  failure: string | null
  system: string
}) {
  const phone = useIsMobile()
  const { table, failure } = props
  const length = spanText(
    table.startedAt,
    table.endedAt,
    table.state === 'FAILED' ? null : props.readAt,
  )
  return (
    <TableRow>
      <TableCell className="whitespace-normal px-sm">
        <span className="flex flex-col gap-xs">
          <span className="wrap-anywhere">{textOf(table.label)}</span>
          {phone && (
            <span className="text-text-2 tabular-nums">{phoneCountsText(length, table.read)}</span>
          )}
          {table.totals !== null && <Totals totals={table.totals} system={props.system} />}
          {failure !== null && <span className="text-danger-text">{failure}</span>}
        </span>
      </TableCell>
      {!phone && (
        <>
          <TableCell className="px-sm tabular-nums">
            {table.startedAt === null ? NO_VALUE : clockOf(table.startedAt)}
          </TableCell>
          <TableCell className="px-sm tabular-nums">
            {table.endedAt === null ? NO_VALUE : clockOf(table.endedAt)}
          </TableCell>
          <TableCell className="px-sm tabular-nums">{length}</TableCell>
          <TableCell className="px-sm tabular-nums">{rowsText(table.read)}</TableCell>
        </>
      )}
      <TableCell className="px-sm">
        <State state={table.state} open={props.readAt !== null} />
      </TableCell>
    </TableRow>
  )
}

const TABLE_WIDTHS = [undefined, 'w-16', 'w-16', 'w-24', 'w-20', 'w-40'] as const

type Said = { readAt: number; system: string; weekly: boolean }

function RoundTables(props: Said & { round: LakeCopyRun }) {
  const { t } = useTranslation('connectors')
  const phone = useIsMobile()
  const { run, tables } = props.round
  const label = run.outcome === 'ERROR' && tables !== null ? labelOf(run, tables) : null
  const said = { weekly: props.weekly, label }
  const failure = run.outcome === 'ERROR' ? runFailureText(run, props.system, said) : null
  const failedIn = run.outcome === 'ERROR' ? run.failedTable : null
  const onItsTable = tables?.some((table) => table.name === failedIn) ?? false
  const columns = runTableColumns()
  const shown = columns
    .map((name, at) => ({ name, width: TABLE_WIDTHS[at] }))
    .filter((_, at) => !phone || at === 0 || at === columns.length - 1)
  return (
    <div className="flex flex-col gap-sm">
      {run.outcome === 'ERROR' && !onItsTable && (
        <p className="text-danger-text">{stoppedRunText(run, props.system, said)}</p>
      )}
      {tables === null && <p className="text-text-2">{t('runs.withoutResult')}</p>}
      {tables?.length === 0 && <p className="text-text-2">{t('runs.withoutYours')}</p>}
      {tables !== null && tables.length > 0 && (
        <div className="rounded-object bg-surface-3">
          <Table
            aria-label={t('runs.tablesOf', {
              startedAt: dayMonthAndHour(run.startedAt),
            })}
            // Never narrower than the fixed columns and a name: below that it scrolls sideways.
            className={cn('table-fixed', !phone && 'min-w-148')}
          >
            <colgroup>
              {shown.map((column) => (
                <col key={column.name} className={column.width} />
              ))}
            </colgroup>
            <TableHeader>
              <TableRow>
                {shown.map((column) => (
                  <TableHead key={column.name} className="px-sm">
                    {column.name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tables.map((table) => (
                <TableLine
                  key={table.id}
                  table={table}
                  readAt={run.outcome === 'RUNNING' ? props.readAt : null}
                  failure={table.name === failedIn ? failure : null}
                  system={props.system}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

/** One round as a group of the list: its line, and under it the tables when opened. */
function Round(props: Said & { round: LakeCopyRun }) {
  const phone = useIsMobile()
  const { run } = props.round
  const [open, setOpen] = useState(run.outcome === 'RUNNING')
  const length = spanText(
    run.startedAt,
    run.outcome === 'RUNNING' ? null : run.endedAt,
    props.readAt,
  )
  const read = readOfRound(props.round)
  const tried = attemptText(run.attempt)
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={<tbody className="border-line border-b last:border-b-0" />}
    >
      <tr>
        <TableCell className="whitespace-normal px-sm">
          <span className="flex flex-col gap-xs">
            <CollapsibleTrigger
              render={<Button variant="ghost" size="sm" className="group w-fit tabular-nums" />}
            >
              <ChevronDownIcon
                aria-hidden="true"
                className="-rotate-90 group-data-[panel-open]:rotate-0"
              />
              {dayMonthAndHour(run.startedAt)}
            </CollapsibleTrigger>
            {tried !== null && <span className="px-sm text-text-2">{tried}</span>}
            {phone && (
              <span className="px-sm text-text-2 tabular-nums">
                {phoneCountsText(length, read)}
              </span>
            )}
          </span>
        </TableCell>
        {!phone && (
          <>
            <TableCell className="px-sm tabular-nums">{length}</TableCell>
            <TableCell className="px-sm tabular-nums">{rowsText(read)}</TableCell>
          </>
        )}
        <TableCell className="px-sm">
          <RunBadge run={run} />
        </TableCell>
      </tr>
      <CollapsibleContent render={<tr />}>
        <TableCell
          colSpan={phone ? 2 : runsColumns().length}
          className="whitespace-normal px-sm pt-0"
        >
          <RoundTables {...props} />
        </TableCell>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The tab "Rodadas" of a connection: its copy's rounds, newest first, the open one already open. */
export function LakeCopyRuns(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  system: string
  /** The copy reads every table whole on Sunday. */
  weekly: boolean
}) {
  const { t } = useTranslation('connectors')
  const rounds = useLakeCopyRuns(props.companyId, props.connectionId)
  if (rounds.isPending) return <Skeleton className="h-24 w-full" />
  if (rounds.isError)
    return <ReadFailure text={sentenceOf(rounds.error)} onRetry={() => void rounds.refetch()} />
  if (rounds.data.length === 0) return <Empty>{t('runs.never')}</Empty>
  return (
    <FramedTable
      aria-label={t('runs.label')}
      columns={[
        { name: runsColumns()[0] },
        { name: runsColumns()[1], leavesOnPhone: true, width: 'w-28 @xl:w-32' },
        { name: runsColumns()[2], leavesOnPhone: true, width: 'w-28 @xl:w-32' },
        { name: runsColumns()[3], width: 'w-36 lg:w-40' },
      ]}
      showHeader
    >
      {rounds.data.map((round) => (
        <Round
          key={round.run.id}
          round={round}
          readAt={rounds.dataUpdatedAt}
          system={props.system}
          weekly={props.weekly}
        />
      ))}
    </FramedTable>
  )
}
