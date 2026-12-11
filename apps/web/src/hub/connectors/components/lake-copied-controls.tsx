import type { LakeFullRead, LakeInterval, LakeTablesOfConnection } from '@conexus/hub-api'
import { useState } from 'react'
import { Button } from '../../../components/ui/button.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { clockOf, dayAndHour } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { isFuture, isMarked } from '../utils/lake-pick.ts'
import { fullReadText, intervalText } from '../utils/lake-run-sentences.ts'
import { runningForText, sinceOfTableText } from '../utils/lake-sentences.ts'
import { FullReadField, FullReadLine } from './full-read-field.tsx'
import { IntervalField } from './interval-field.tsx'
import { StopDialog } from './lake-read-again.tsx'
import { SinceField } from './since-field.tsx'

export function Controls(props: {
  /** False: the copy cannot read the source, so only "Salvar" is left, to unmark, for who may. */
  served: boolean
  editable: boolean
  interval: LakeInterval
  since: string
  savedSince: string
  fullRead: LakeFullRead
  /** The saved copy's; shown only while the choice on screen is the saved one. */
  nextFull: string | null
  dirty: boolean
  saving: boolean
  onInterval: (interval: LakeInterval) => void
  onSince: (since: string) => void
  onFullRead: (fullRead: LakeFullRead) => void
  onSave: () => void
}) {
  const line = <FullReadLine manual={props.interval === 'MANUAL'} next={props.nextFull} />
  const save = (
    <Button
      variant="primary"
      disabled={!props.dirty || props.saving || isFuture(props.since)}
      onClick={props.onSave}
    >
      {i18n.t('connectors:save')}
    </Button>
  )
  if (!props.served) return props.editable && <div className="flex flex-wrap gap-md">{save}</div>
  if (!props.editable) {
    return (
      <div className="flex flex-wrap items-center gap-md">
        <p className="text-text-2">
          {i18n.t('connectors:lake.savedLine', {
            interval: intervalText(props.interval),
            since:
              props.savedSince === ''
                ? i18n.t('connectors:since.wholeHistory')
                : sinceOfTableText(props.savedSince),
            fullRead: fullReadText(props.fullRead),
          })}
        </p>
        {line}
        <Button variant="primary" disabled>
          {i18n.t('connectors:save')}
        </Button>
      </div>
    )
  }
  return (
    <div className="grid gap-lg md:grid-cols-2">
      <IntervalField value={props.interval} onChange={props.onInterval} />
      <SinceField value={props.since} onChange={props.onSince} help={false} />
      <FullReadField value={props.fullRead} onChange={props.onFullRead}>
        {line}
      </FullReadField>
      <div className="flex flex-wrap gap-md md:col-span-2">{save}</div>
    </div>
  )
}

type Ended = Exclude<NonNullable<LakeTablesOfConnection['lastRun']>, { outcome: 'RUNNING' }>

function endedText(round: Ended) {
  if (round.outcome === 'INTERRUPTED' && round.stoppedBy !== null)
    return i18n.t('connectors:stop.by', {
      name: round.stoppedBy.name,
      time: clockOf(round.endedAt),
    })
  return i18n.t('connectors:runs.last', { when: dayAndHour(round.endedAt) })
}

/** "Rodar agora", "Parar cópia" while a round is open, "Ler tudo de novo" and the round, open or last, under the controls. */
export function RunBar(props: {
  lake: LakeTablesOfConnection
  /** When the screen read `lake`. */
  readAt: number
  editable: boolean
  running: boolean
  stale: boolean
  stop: { stopping: boolean; pending: boolean; send: () => Promise<void> }
  onRun: () => void
  onReadAgain: () => void
}) {
  const { lake, stop } = props
  const [asking, setAsking] = useState(false)
  return (
    <div className="flex flex-col gap-md">
      <Separator />
      <div className="flex flex-wrap items-center gap-md">
        <Button disabled={!props.editable || props.running} onClick={props.onRun}>
          {i18n.t('connectors:lake.runNow')}
        </Button>
        {lake.lastRun?.outcome === 'RUNNING' && (
          <Button
            disabled={!props.editable || stop.stopping}
            focusableWhenDisabled={stop.stopping}
            onClick={() => setAsking(true)}
          >
            {stop.stopping ? i18n.t('connectors:stop.stopping') : i18n.t('connectors:stop.button')}
          </Button>
        )}
        <Button
          disabled={!props.editable || props.stale || props.running}
          onClick={props.onReadAgain}
        >
          {i18n.t('connectors:lake.readAll')}
        </Button>
        {lake.lastRun !== null && (
          <p className="text-text-2 tabular-nums">
            {lake.lastRun.outcome === 'RUNNING'
              ? runningForText(lake.lastRun.startedAt, props.readAt)
              : endedText(lake.lastRun)}
          </p>
        )}
        <StopDialog
          open={asking}
          tables={lake.tables.filter(isMarked)}
          pending={stop.pending}
          onConfirm={async () => {
            await stop.send()
            setAsking(false)
          }}
          onCancel={() => setAsking(false)}
        />
      </div>
    </div>
  )
}
