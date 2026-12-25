import { cn } from '../platform/cn.ts'

/** One day of a source's life. */
export type Day = {
  key: string
  outcome: 'ok' | 'failed' | 'none' | 'running'
  /** What the pointer reads on the day, such as its date and what happened. */
  title: string
}

const OUTCOME: Record<Day['outcome'], string> = {
  ok: 'bg-success/60',
  failed: 'bg-danger',
  none: 'bg-surface-4',
  running: 'bg-success/40 motion-safe:animate-pulse',
}

/**
 * One bar a day, oldest first: health without reading a table. The strip is one picture to a screen
 * reader, so `label` says what it shows in words (design V35).
 */
export function DayStrip(props: {
  days: readonly Day[]
  label: string
  /** The first and the last day, written under the strip. */
  ends?: readonly [string, string]
}) {
  return (
    <div data-slot="day-strip" className="w-full">
      <div
        role="img"
        aria-label={props.label}
        className="group/days flex h-6 items-stretch gap-0.5"
      >
        {props.days.map((day) => (
          <span
            key={day.key}
            title={day.title}
            data-outcome={day.outcome}
            className={cn(
              'min-w-0.5 flex-1 rounded-xs transition-opacity duration-control group-hover/days:opacity-45 hover:opacity-100!',
              OUTCOME[day.outcome],
            )}
          />
        ))}
      </div>
      {props.ends !== undefined && (
        <div className="flex justify-between pt-xs text-eyebrow text-text-2 tabular-nums">
          <span>{props.ends[0]}</span>
          <span>{props.ends[1]}</span>
        </div>
      )}
    </div>
  )
}
