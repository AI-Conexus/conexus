import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import { textOf } from '../../../platform/i18n.ts'
import type { MarkedTable, Picks, Table } from '../utils/lake-pick.ts'
import { missingOf, parentOf, toggled } from '../utils/lake-pick.ts'
import { labelOf, missingText, modeText, runFailureText } from '../utils/lake-run-sentences.ts'
import { sinceOfRowText } from '../utils/lake-sentences.ts'
import { AccountColumns, factsOf } from './lake-picker.tsx'
import { EmptyDialog, ReadTableAgainDialog } from './lake-read-again.tsx'
import { MissingBadge, RunningBadge } from './run-badge.tsx'

const SPACE = ' '

/** The state of a copied table: where it is while the connection's round is open, else how its last one ended. */
/** The lake names of the copied tables, with the labels the texts use for them. */
function namedOf(all: readonly Table[]) {
  return all.flatMap((table) =>
    table.copy.kind === 'MARKED' ? [{ name: table.copy.name, label: table.label }] : [],
  )
}

function Status(props: {
  table: Table
  all: readonly Table[]
  running: boolean
  system: string
  weekly: boolean
}) {
  const { t } = useTranslation('connectors')
  const { copy } = props.table
  const run = copy.kind === 'MARKED' ? copy.lastRun : null
  const missing = missingOf(props.all, props.table, props.weekly)
  if (missing !== null) {
    return (
      <span className="flex flex-col gap-xs">
        <MissingBadge />
        <span className="text-text-2">{missingText(missing, props.table, props.system)}</span>
      </span>
    )
  }
  if (props.running)
    return <RunningBadge progress={run?.outcome === 'RUNNING' ? run.progress : null} />
  if (run === null) return null
  if (run.outcome === 'INTERRUPTED') return <Badge>{t('run.interrupted')}</Badge>
  if (run.outcome === 'ERROR') {
    return (
      <span className="flex flex-col gap-xs">
        <Badge tone="danger">{t('run.withError')}</Badge>
        <span className="text-text-2">
          {runFailureText(run, props.system, {
            weekly: props.weekly,
            label: labelOf(run, namedOf(props.all)),
          })}
        </span>
      </span>
    )
  }
  return run.outcome === 'COMPLETE' ? <Badge tone="success">{t('run.upToDate')}</Badge> : null
}

/**
 * The writes a table's own failure asks for: its rows leave the lake if it is really empty, or it
 * alone is read whole again; and whether a round is open or one is being asked.
 */
export type TableAsks = {
  running: boolean
  pending: boolean
  empty: (source: Table['source']) => Promise<void>
  readAgain: (source: Table['source']) => Promise<void>
}

/** The table's last round, when it ended with `code` on this very table. */
function failedHere({ copy }: Table, code: 'COPY_SOURCE_EMPTIED' | 'COPY_COLUMN_TYPE_CHANGED') {
  if (copy.kind !== 'MARKED' || copy.lastRun?.outcome !== 'ERROR') return null
  const run = copy.lastRun
  return run.code === code && run.failedTable === copy.name ? run : null
}

function ReallyEmpty(props: { table: Table; asks: TableAsks; editable: boolean }) {
  const { t } = useTranslation('connectors')
  const { table, asks } = props
  const [asking, setAsking] = useState(false)
  return (
    <div>
      <Button disabled={!props.editable || asks.running} onClick={() => setAsking(true)}>
        {t('empty.really')}
      </Button>
      <EmptyDialog
        open={asking}
        label={textOf(table.label)}
        pending={asks.pending}
        onConfirm={async () => {
          await asks.empty(table.source)
          setAsking(false)
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  )
}

function ReadAgain(props: {
  table: Table
  editable: boolean
  run: Extract<NonNullable<MarkedTable['copy']['lastRun']>, { outcome: 'ERROR' }>
  since: string
  system: string
  asks: TableAsks
}) {
  const { t } = useTranslation('connectors')
  const { table, asks } = props
  const [asking, setAsking] = useState(false)
  return (
    <div>
      <Button disabled={!props.editable || asks.running} onClick={() => setAsking(true)}>
        {t('lake.readAgainConfirm')}
      </Button>
      <ReadTableAgainDialog
        open={asking}
        table={table}
        column={props.run.changedColumn}
        since={props.since}
        system={props.system}
        pending={asks.pending}
        onConfirm={async () => {
          await asks.readAgain(table.source)
          setAsking(false)
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  )
}

/** The round that saw the header change: which columns entered, and which stay empty from then on. */
function HeaderChanged(props: { change: NonNullable<MarkedTable['copy']['columnsChanged']> }) {
  const { t } = useTranslation('connectors')
  const { at, added, removed } = props.change
  return (
    <p className="max-w-message break-words">
      {[
        t('lake.columnsChanged', { when: dayAndHour(at) }),
        added.length > 0 ? t('lake.columnsAdded', { names: added.join(', ') }) : null,
        removed.length > 0 ? t('lake.columnsRemoved', { names: removed.join(', ') }) : null,
      ]
        .filter((sentence) => sentence !== null)
        .join(' ')}
    </p>
  )
}

export function CopiedRow(props: {
  table: Table
  all: readonly Table[]
  picks: Picks
  since: string | null
  running: boolean
  system: string
  editable: boolean
  weekly: boolean
  asks: TableAsks
  onPicks: (picks: Picks) => void
}) {
  const { t } = useTranslation('connectors')
  const { table, picks } = props
  const { copy } = table
  const name = copy.kind === 'MARKED' ? copy.name : ''
  const changed = failedHere(table, 'COPY_COLUMN_TYPE_CHANGED')
  const parent = parentOf(props.all, table)
  const withIt = parent !== undefined && picks.marked.has(parent.source) ? parent : undefined
  return (
    <li className="flex gap-md border-b border-line py-md last:border-b-0">
      <Checkbox
        aria-label={textOf(table.label)}
        checked={withIt !== undefined || picks.marked.has(table.source)}
        disabled={!props.editable || withIt !== undefined}
        onCheckedChange={(next) => props.onPicks(toggled(props.all, picks, [table.source], next))}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
          <span className="font-medium">{textOf(table.label)}</span>
          {/* A database table has no columns to count before its first copy. */}
          <span className="font-mono text-fact text-text-2">{factsOf(table)}</span>
          <Status
            table={table}
            all={props.all}
            running={props.running}
            system={props.system}
            weekly={props.weekly}
          />
        </div>
        <p className="flex flex-col text-text-2 sm:flex-row sm:gap-x-md">
          <span>{modeText(table.mode)}</span>
          {props.since !== null && (
            <span className="tabular-nums">
              {table.limited ? sinceOfRowText(props.since) : t('since.wholeHistoryRow')}
            </span>
          )}
        </p>
        <AccountColumns dictionary={table.dictionary} />
        {copy.kind === 'MARKED' && copy.columnsChanged !== undefined && (
          <HeaderChanged change={copy.columnsChanged} />
        )}
        {withIt !== undefined && (
          <p className="max-w-message text-text-2">
            {t('lake.comesWith', {
              label: textOf(withIt.label),
              system: props.system,
            })}
          </p>
        )}
        <p className="text-text-2">
          <span className="font-mono text-fact text-text">{name}</span>
          {SPACE}
          <span>{t('lake.nameFixed')}</span>
        </p>
        {failedHere(table, 'COPY_SOURCE_EMPTIED') !== null && (
          <ReallyEmpty table={table} asks={props.asks} editable={props.editable} />
        )}
        {changed !== null && (
          <ReadAgain
            table={table}
            editable={props.editable}
            run={changed}
            since={props.since ?? ''}
            system={props.system}
            asks={props.asks}
          />
        )}
      </div>
    </li>
  )
}
