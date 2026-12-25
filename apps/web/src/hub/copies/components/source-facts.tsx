import type { Connection, LakeTablesOfConnection } from '@conexus/hub-api'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { LayerGlyph } from '../../../components/layer-glyph.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { cn } from '../../../platform/cn.ts'
import {
  clockOf,
  dayAndMonth,
  dayMonthAndHour,
  dayOf,
  lengthText,
} from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { intervalText } from '../../connectors/utils/lake-run-sentences.ts'

/** The hour of a time today, and the day with it for any other. */
function when(instant: string): string {
  return dayOf(instant) === dayOf(new Date().toISOString())
    ? clockOf(instant)
    : dayMonthAndHour(instant)
}

/** How often the copy runs: "a cada 15 min", or the word for a copy only a person starts. */
function intervalLine(interval: NonNullable<LakeTablesOfConnection['interval']>): string {
  return interval === 'MANUAL'
    ? intervalText(interval)
    : i18n.t('copies:sources.facts.every', { interval: intervalText(interval) })
}

function lastLine(lastRun: LakeTablesOfConnection['lastRun']): string | undefined {
  if (lastRun === null) return undefined
  if (lastRun.outcome === 'RUNNING') return when(lastRun.startedAt)
  return `${when(lastRun.startedAt)}, ${lengthText(lastRun.startedAt, lastRun.endedAt)}`
}

/** When the next copy starts: only reconnecting brings a refused connection back, and a manual one waits for a person. */
function nextLine(connection: Connection, lake: LakeTablesOfConnection): string | undefined {
  if (connection.state === 'REMOVING' || lake.interval === null) return undefined
  if (connection.state === 'NEEDS_REAUTH') return i18n.t('copies:sources.facts.onReconnect')
  return lake.next === null ? i18n.t('copies:sources.facts.onDemand') : when(lake.next)
}

/** The facts of one source: who linked it, where its data goes and when it is copied, with who read it. */
export function SourceFacts(props: {
  connection: Connection
  lake: LakeTablesOfConnection | undefined
  readers: ReactNode
  className?: string
}) {
  const { t } = useTranslation('copies')
  const { connection, lake } = props
  const day = dayAndMonth(connection.linkedAt)
  const interval = lake?.interval ?? null
  const last = lake === undefined ? undefined : lastLine(lake.lastRun)
  const next = lake === undefined ? undefined : nextLine(connection, lake)
  return (
    <Card className={cn('items-stretch', props.className)}>
      <dl>
        <Fact label={t('sources.facts.linkedBy')} spread>
          {connection.linkedBy === null
            ? day
            : t('sources.facts.linkedByOn', { name: connection.linkedBy.name, day })}
        </Fact>
        <Fact label={t('sources.facts.copiesTo')} spread>
          <LayerGlyph layer="bronze" />
        </Fact>
        {interval !== null && (
          <Fact label={t('sources.facts.interval')} spread>
            {intervalLine(interval)}
          </Fact>
        )}
        {last !== undefined && (
          <Fact label={t('sources.facts.last')} spread>
            {last}
          </Fact>
        )}
        {next !== undefined && (
          <Fact label={t('sources.facts.next')} spread>
            {next}
          </Fact>
        )}
      </dl>
      {props.readers}
    </Card>
  )
}
