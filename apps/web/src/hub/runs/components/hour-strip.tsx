import type { DayHour } from '@conexus/contracts'
import { DAY_ZONE } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { Bar, BarChart, Text, XAxis, YAxis } from 'recharts'
import { ChartContainer } from '../../../components/ui/chart.tsx'

const HOUR = new Intl.DateTimeFormat('en-US', {
  timeZone: DAY_ZONE,
  hour: 'numeric',
  hourCycle: 'h23',
})

/** The hours the axis names, besides the current one. */
const NAMED = [0, 6, 18]

/** A label of the first or last hours grows inwards, so the strip's edge never cuts it. */
function anchorOf(hour: number) {
  if (hour < 3) return 'start'
  return hour > 20 ? 'end' : 'middle'
}

/**
 * The day's 24 hours as bars, as Databricks' "Finished runs count": what worked in green, what
 * failed in red, the current hour outlined. The words say the same for who cannot see it.
 */
export function HourStrip({ hours, now = new Date() }: { hours: readonly DayHour[]; now?: Date }) {
  const { t } = useTranslation('runs')
  const current = Number(HOUR.format(now))
  // An hour with no run draws a low mark, so the day reads as 24 hours.
  const tallest = Math.max(1, ...hours.map((hour) => hour.ok + hour.failed))
  const data = hours.map((hour, at) => ({
    at,
    ...hour,
    quiet: hour.ok + hour.failed === 0 ? tallest * 0.08 : 0,
  }))
  const failed = hours.flatMap((hour, at) =>
    hour.failed > 0 ? [t('strip.failedAt', { hour: at, count: hour.failed })] : [],
  )
  const said = [
    t('strip.label', {
      count: hours.reduce((sum, hour) => sum + hour.ok + hour.failed, 0),
    }),
    ...failed,
  ].join('. ')
  return (
    <div role="img" aria-label={said}>
      <ChartContainer
        className="h-16"
        config={{
          ok: { color: 'var(--color-success)' },
          failed: { color: 'var(--color-danger)' },
          quiet: { color: 'var(--color-line)' },
        }}
      >
        <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
          <XAxis
            dataKey="at"
            tickLine={false}
            interval={0}
            tickFormatter={(at: number) => {
              if (at === current) return t('strip.now', { hour: at })
              return NAMED.includes(at) && Math.abs(at - current) > 1
                ? t('strip.hour', { hour: at })
                : ''
            }}
            tick={({ payload, tickFormatter, ...label }) => (
              <Text {...label} textAnchor={anchorOf(payload.value)}>
                {tickFormatter?.(payload.value, payload.index)}
              </Text>
            )}
          />
          <YAxis hide />
          <Bar dataKey="quiet" stackId="runs" fill="var(--color-quiet)" isAnimationActive={false} />
          <Bar dataKey="ok" stackId="runs" fill="var(--color-ok)" isAnimationActive={false} />
          <Bar
            dataKey="failed"
            stackId="runs"
            fill="var(--color-failed)"
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>
    </div>
  )
}
