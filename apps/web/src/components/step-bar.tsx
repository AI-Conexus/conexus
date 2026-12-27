import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import { cn } from '../platform/cn.ts'
import { i18n } from '../platform/i18n.ts'

// The wizard's bar as the Nekt draws it (numbered steps, the done ones ticked, the current one
// marked), built from the sheet's tokens; no library has the piece. It is a list to read, not a
// control: no step is a tab stop, since the window moves the person with its own buttons.
// Under `sm` the bar gives way to one line, "Passo n de N · nome", which the caller words.
export function StepBar(props: {
  /** The list's name for a screen reader. */
  label: string
  steps: readonly string[]
  /** The step being done, from 0; null when all are done. */
  current: number | null
  /** What a screen reader hears after a step already done, which the tick alone does not say. */
  doneLabel: string
  /** The one line that stands for the bar under `sm`. */
  phoneLine: string
  /** `vertical` stacks the steps in a window's side column. */
  orientation?: 'horizontal' | 'vertical'
  className?: string
}) {
  const vertical = props.orientation === 'vertical'
  const { steps, current } = props
  return (
    <div data-slot="step-bar" className={props.className}>
      <ol
        aria-label={props.label}
        className={cn(
          'flex gap-sm text-text-2 max-sm:hidden',
          vertical ? 'flex-col' : 'flex-wrap items-center',
        )}
      >
        {steps.map((name, at) => {
          const done = current === null || at < current
          const now = at === current
          return (
            <li
              key={name}
              aria-current={now ? 'step' : undefined}
              className="flex items-center gap-sm"
            >
              {at > 0 && !vertical && <ChevronRightIcon aria-hidden="true" className="size-3.5" />}
              <span
                className={cn(
                  'flex size-5 items-center justify-center rounded-pill border text-eyebrow tabular-nums',
                  now ? 'border-accent bg-surface text-text' : 'border-line bg-surface-3',
                  done && 'border-transparent lit',
                )}
              >
                {done ? <CheckIcon aria-hidden="true" className="size-3" /> : at + 1}
              </span>
              <span className={now ? 'font-medium text-text' : undefined}>{name}</span>
              {done && (
                <span className="sr-only">
                  {i18n.t('stepBar.done', { label: props.doneLabel })}
                </span>
              )}
            </li>
          )
        })}
      </ol>
      <p className="text-text-2 sm:hidden">{props.phoneLine}</p>
    </div>
  )
}
