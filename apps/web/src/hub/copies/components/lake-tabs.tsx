import type { LakeRun, LakeTableSummary, LocalizedText } from '@conexus/hub-api'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { ColumnsTable } from '../../../components/columns-table.tsx'
import { Fact } from '../../../components/fact.tsx'
import { Empty } from '../../../components/states.tsx'
import { count } from '../../../platform/dates.ts'
import { textOf } from '../../../platform/i18n.ts'
import { MissingBadge, RunBadge } from '../../connectors/components/run-badge.tsx'
import { nativeText } from '../../connectors/utils/connection-sentences.ts'
import {
  intervalText,
  labelOf,
  missingText,
  modeText,
  stoppedRunText,
} from '../../connectors/utils/lake-run-sentences.ts'
import { sinceOfTableText } from '../../connectors/utils/lake-sentences.ts'
import {
  columnColumns,
  columnsCountText,
  NO_VALUE,
  retryNextText,
  runKindText,
  systemAnswered,
} from '../utils/copied-table-sentences.ts'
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

function nextText(t: TFunction<'copies'>, table: LakeTableSummary): string {
  if (table.interval === 'MANUAL') return t('manualNext')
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
  const { t } = useTranslation('copies')
  const { table, system } = props
  const run = table.lastRun
  return (
    <dl className="flex flex-col">
      <Fact label={t('fact.lastRun')}>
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
      <Fact label={t('fact.lakeRows')}>
        <span className="tabular-nums">{table.rows === null ? NO_VALUE : count(table.rows)}</span>
      </Fact>
      <Fact label={t('fact.columns')}>
        <span className="tabular-nums">{table.columns.length}</span>
      </Fact>
      <Fact label={t('fact.nextRun')}>
        <span className="tabular-nums">{nextText(t, table)}</span>
      </Fact>
      <Fact label={t('fact.interval')}>{intervalText(table.interval)}</Fact>
    </dl>
  )
}

/** The columns the last read of the dictionary kept; a table the source lacks says so over them. */
export function Columns({ table, system }: { table: LakeTableSummary; system: string }) {
  const { t } = useTranslation(['connectors', 'copies'])
  const missing = table.missing === null ? null : missingText(table.missing, table, system)
  if (table.columns.length === 0) return <Empty>{missing ?? t('pick.dictionaryOut')}</Empty>
  return (
    <div className="flex flex-col gap-md">
      {missing !== null && <p className="max-w-message text-text-2">{missing}</p>}
      <p className="text-text-2 tabular-nums">{columnsCountText(table.columns.length)}</p>
      <ColumnsTable
        label={t('copies:columns.label')}
        heads={columnColumns()}
        columns={table.columns.map((column) => ({
          ...column,
          description: column.description && textOf(column.description),
        }))}
        padded
      />
    </div>
  )
}

const SPACE = ' '
const SEPARATOR = ' · '

export function Details(props: { table: LakeTableSummary; system: string }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const { table, system } = props
  return (
    <div className="flex flex-col gap-md">
      <dl className="flex flex-col">
        <Fact label={t('fact.lakeName')}>
          <span className="font-mono text-fact">{table.name}</span>
          {SPACE}
          <span className="text-text-2">{t('connectors:lake.nameFixed')}</span>
        </Fact>
        <Fact label={t('fact.origin')}>
          <span className="font-mono text-fact">{table.source}</span>
          <span className="text-text-2">
            {SEPARATOR}
            {system}
          </span>
        </Fact>
        <Fact label={t('fact.connection')}>{table.connection.name}</Fact>
        <Fact label={t('fact.mode')}>{modeText(table.mode)}</Fact>
        <Fact label={t('fact.start')}>
          {table.startDate === null
            ? t('connectors:since.wholeHistory')
            : sinceOfTableText(table.startDate)}
        </Fact>
        <Fact label={t('fact.history')}>{t('noHistory')}</Fact>
      </dl>
      <p className="text-text-2">{t('connectors:lake.rowsStay')}</p>
    </div>
  )
}
