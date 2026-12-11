import { useState } from 'react'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { textOf } from '../../../platform/i18n.ts'
import {
  columnsText,
  comesWithText,
  INTERRUPTED,
  NAME_FIXED,
  READ_AGAIN_CONFIRM,
  REALLY_EMPTY,
  sinceOfRowText,
  UP_TO_DATE,
  WHOLE_HISTORY_ROW,
  WITH_ERROR,
} from '../lake-text.ts'
import { labelOf, missingText, modeText, runFailureText } from '../lake-words.ts'
import type { MarkedTable, Picks, Table } from '../utils/lake-pick.ts'
import { missingOf, parentOf, toggled } from '../utils/lake-pick.ts'
import { EmptyDialog, ReadTableAgainDialog } from './lake-read-again.tsx'
import { MissingBadge, RunningBadge } from './run-badge.tsx'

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
  if (run.outcome === 'INTERRUPTED') return <Badge>{INTERRUPTED}</Badge>
  if (run.outcome === 'ERROR') {
    return (
      <span className="flex flex-col gap-xs">
        <Badge tone="danger">{WITH_ERROR}</Badge>
        <span className="text-text-2">
          {runFailureText(run, props.system, {
            weekly: props.weekly,
            label: labelOf(run, namedOf(props.all)),
          })}
        </span>
      </span>
    )
  }
  return run.outcome === 'COMPLETE' ? <Badge tone="success">{UP_TO_DATE}</Badge> : null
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
  const { table, asks } = props
  const [asking, setAsking] = useState(false)
  return (
    <div>
      <Button disabled={!props.editable || asks.running} onClick={() => setAsking(true)}>
        {REALLY_EMPTY}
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
  const { table, asks } = props
  const [asking, setAsking] = useState(false)
  return (
    <div>
      <Button disabled={!props.editable || asks.running} onClick={() => setAsking(true)}>
        {READ_AGAIN_CONFIRM}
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
  const { table, picks } = props
  const name = table.copy.kind === 'MARKED' ? table.copy.name : ''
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
          <span className="font-mono text-fact text-text-2">
            {table.source}
            {table.dictionary.kind === 'FOUND' && ` · ${columnsText(table.dictionary.columns)}`}
          </span>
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
              {table.limited ? sinceOfRowText(props.since) : WHOLE_HISTORY_ROW}
            </span>
          )}
        </p>
        {withIt !== undefined && (
          <p className="max-w-message text-text-2">
            {comesWithText(textOf(withIt.label), props.system)}
          </p>
        )}
        <p className="text-text-2">
          <span className="font-mono text-fact text-text">{name}</span> <span>· {NAME_FIXED}</span>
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
