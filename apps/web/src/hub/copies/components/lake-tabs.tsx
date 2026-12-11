import type { LakeRun, LakeTableSummary, LocalizedText } from '@conexus/hub-api'
import { ColumnsTable } from '../../../components/columns-table.tsx'
import { Fact } from '../../../components/fact.tsx'
import { Empty } from '../../../components/states.tsx'
import { count } from '../../../platform/dates.ts'
import { textOf } from '../../../platform/i18n.ts'
import { MissingBadge, RunBadge } from '../../connectors/components/run-badge.tsx'
import {
  DICTIONARY_OUT,
  LINES_STAY,
  NAME_FIXED,
  sinceOfTableText,
  WHOLE_HISTORY,
} from '../../connectors/lake-text.ts'
import {
  intervalText,
  labelOf,
  missingText,
  modeText,
  stoppedRunText,
} from '../../connectors/lake-words.ts'
import { nativeText } from '../../connectors/text.ts'
import {
  COLUMN_COLUMNS,
  COLUMNS_FACT,
  CONNECTION_FACT,
  columnsCountText,
  HISTORY_FACT,
  INTERVAL_FACT,
  LAKE_NAME_FACT,
  LAKE_ROWS,
  LAST_RUN,
  MANUAL_NEXT,
  MODE_FACT,
  NEXT_RUN,
  NO_HISTORY,
  NO_VALUE,
  ORIGIN_FACT,
  retryNextText,
  runKindText,
  START_FACT,
  systemAnswered,
  TABLE_COLUMNS,
} from '../text.ts'
import { whenText } from './lake-state.tsx'

/** What a round that ended with an error says: the sentence of its code, where it stopped, and the system's own answer. */
export function Failed(props: {
  run: Extract<LakeRun, { outcome: 'ERROR' }>
  system: string
  /** The connection's tables, whose labels name the one the round stopped on. */
  tables: readonly Readonly<{ name: string; label: LocalizedText }>[]
}) {
  const { run } = props
  return (
    <span role="alert" className="mt-xs flex flex-col gap-xs">
      <span className="text-danger-text">
        {stoppedRunText(run, props.system, { label: labelOf(run, props.tables) })}
      </span>
      {run.system !== null && systemAnswered(run.code) && (
        <span className="text-text-2">{nativeText(run.system, props.system)}</span>
      )}
    </span>
  )
}

function nextText(table: LakeTableSummary): string {
  if (table.interval === 'MANUAL') return MANUAL_NEXT
  const retry = table.lastRun?.outcome === 'ERROR' ? table.lastRun.retryAt : null
  if (retry !== null && (table.next === null || retry <= table.next))
    return retryNextText(whenText(retry))
  return table.next === null ? NO_VALUE : whenText(table.next)
}

export function Overview(props: {
  table: LakeTableSummary
  /** The connection's tables, whose labels the round's sentence names. */
  named: readonly Readonly<{ name: string; label: LocalizedText }>[]
  system: string
}) {
  const { table, system } = props
  const run = table.lastRun
  return (
    <dl className="flex flex-col">
      <Fact label={LAST_RUN}>
        {table.missing !== null ? (
          <span className="flex flex-col gap-xs">
            <MissingBadge />
            <span className="text-text-2">{missingText(table.missing, table, system)}</span>
          </span>
        ) : run === null ? (
          NO_VALUE
        ) : (
          <>
            <span className="flex flex-wrap items-center gap-x-md gap-y-xs">
              <RunBadge run={run} />
              {run.outcome !== 'RUNNING' && (
                <>
                  <span className="tabular-nums">{whenText(run.endedAt)}</span>
                  <span className="text-text-2">{runKindText(run)}</span>
                </>
              )}
            </span>
            {run.outcome === 'ERROR' && <Failed run={run} system={system} tables={props.named} />}
          </>
        )}
      </Fact>
      <Fact label={LAKE_ROWS}>
        <span className="tabular-nums">{table.rows === null ? NO_VALUE : count(table.rows)}</span>
      </Fact>
      <Fact label={COLUMNS_FACT}>
        <span className="tabular-nums">{table.columns.length}</span>
      </Fact>
      <Fact label={NEXT_RUN}>
        <span className="tabular-nums">{nextText(table)}</span>
      </Fact>
      <Fact label={INTERVAL_FACT}>{intervalText(table.interval)}</Fact>
    </dl>
  )
}

/** The columns the last read of the dictionary kept; a table the source lacks says so over them. */
export function Columns({ table, system }: { table: LakeTableSummary; system: string }) {
  const missing = table.missing === null ? null : missingText(table.missing, table, system)
  if (table.columns.length === 0) return <Empty>{missing ?? DICTIONARY_OUT}</Empty>
  return (
    <div className="flex flex-col gap-md">
      {missing !== null && <p className="max-w-message text-text-2">{missing}</p>}
      <p className="text-text-2 tabular-nums">{columnsCountText(table.columns.length)}</p>
      <ColumnsTable
        label={TABLE_COLUMNS}
        heads={COLUMN_COLUMNS}
        columns={table.columns.map((column) => ({
          ...column,
          description: column.description && textOf(column.description),
        }))}
        padded
      />
    </div>
  )
}

export function Details(props: { table: LakeTableSummary; system: string }) {
  const { table, system } = props
  return (
    <div className="flex flex-col gap-md">
      <dl className="flex flex-col">
        <Fact label={LAKE_NAME_FACT}>
          <span className="font-mono text-fact">{table.name}</span>{' '}
          <span className="text-text-2">· {NAME_FIXED}</span>
        </Fact>
        <Fact label={ORIGIN_FACT}>
          <span className="font-mono text-fact">{table.source}</span>
          <span className="text-text-2"> · {system}</span>
        </Fact>
        <Fact label={CONNECTION_FACT}>{table.connection.name}</Fact>
        <Fact label={MODE_FACT}>{modeText(table.mode)}</Fact>
        <Fact label={START_FACT}>
          {table.startDate === null ? WHOLE_HISTORY : sinceOfTableText(table.startDate)}
        </Fact>
        <Fact label={HISTORY_FACT}>{NO_HISTORY}</Fact>
      </dl>
      <p className="text-text-2">{LINES_STAY}</p>
    </div>
  )
}
