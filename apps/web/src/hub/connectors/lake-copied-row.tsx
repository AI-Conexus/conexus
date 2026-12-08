import { useState } from 'react'
import { Badge } from '../../ui/badge.tsx'
import { Button } from '../../ui/button.tsx'
import { Checkbox } from '../../ui/checkbox.tsx'
import type { Picks, Table } from './lake-pick.ts'
import { EmptyDialog } from './lake-read-again.tsx'
import {
  columnsText,
  INTERRUPTED,
  NAME_FIXED,
  REALLY_EMPTY,
  sinceOfRowText,
  UP_TO_DATE,
  WHOLE_HISTORY_ROW,
  WITH_ERROR,
} from './lake-text.ts'
import { modeText, runFailureText } from './lake-words.ts'
import { RunningBadge } from './run-badge.tsx'

/** The state of a copied table: where it is while the connection's round is open, else how its last one ended. */
function Status(props: { table: Table; running: boolean; system: string }) {
  const { copy } = props.table
  const run = copy.kind === 'MARKED' ? copy.lastRun : null
  if (props.running)
    return <RunningBadge progress={run?.outcome === 'RUNNING' ? run.progress : null} />
  if (run === null) return null
  if (run.outcome === 'INTERRUPTED') return <Badge>{INTERRUPTED}</Badge>
  if (run.outcome === 'ERROR') {
    return (
      <span className="flex flex-col gap-xs">
        <Badge tone="danger">{WITH_ERROR}</Badge>
        <span className="text-text-2">{runFailureText(run.code, props.system)}</span>
      </span>
    )
  }
  return run.outcome === 'COMPLETE' ? <Badge tone="success">{UP_TO_DATE}</Badge> : null
}

/** The write that lets a table's rows leave the lake, and whether one is open or being asked. */
export type Emptying = {
  running: boolean
  pending: boolean
  send: (source: Table['source']) => Promise<void>
}

/** The last round kept this table's rows because the system answered none of them. */
function cameBackEmpty({ copy }: Table): boolean {
  if (copy.kind !== 'MARKED' || copy.lastRun?.outcome !== 'ERROR') return false
  return copy.lastRun.code === 'COPY_SOURCE_EMPTIED' && copy.lastRun.failedTable === copy.name
}

function ReallyEmpty(props: { table: Table; emptying: Emptying }) {
  const { table, emptying } = props
  const [asking, setAsking] = useState(false)
  return (
    <div>
      <Button disabled={emptying.running} onClick={() => setAsking(true)}>
        {REALLY_EMPTY}
      </Button>
      <EmptyDialog
        open={asking}
        label={table.label}
        pending={emptying.pending}
        onConfirm={async () => {
          await emptying.send(table.source)
          setAsking(false)
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  )
}

export function CopiedRow(props: {
  table: Table
  picks: Picks
  since: string | null
  running: boolean
  system: string
  editable: boolean
  emptying: Emptying
  onPicks: (picks: Picks) => void
}) {
  const { table, picks } = props
  const name = table.copy.kind === 'MARKED' ? table.copy.name : ''
  return (
    <li className="flex gap-md border-b border-line py-md last:border-b-0">
      <Checkbox
        aria-label={table.label}
        checked={picks.marked.has(table.source)}
        disabled={!props.editable}
        onCheckedChange={(next) => {
          const marked = new Set(picks.marked)
          if (next) marked.add(table.source)
          else marked.delete(table.source)
          props.onPicks({ ...picks, marked })
        }}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
          <span className="font-medium">{table.label}</span>
          <span className="font-mono text-fact text-text-2">
            {table.source}
            {table.columns !== null && ` · ${columnsText(table.columns)}`}
          </span>
          <Status table={table} running={props.running} system={props.system} />
        </div>
        <p className="flex flex-col text-text-2 sm:flex-row sm:gap-x-md">
          <span>{modeText(table.mode)}</span>
          {props.since !== null && (
            <span className="tabular-nums">
              {table.limited ? sinceOfRowText(props.since) : WHOLE_HISTORY_ROW}
            </span>
          )}
        </p>
        <p className="text-text-2">
          <span className="font-mono text-fact text-text">{name}</span> <span>· {NAME_FIXED}</span>
        </p>
        {props.editable && cameBackEmpty(table) && (
          <ReallyEmpty table={table} emptying={props.emptying} />
        )}
      </div>
    </li>
  )
}
