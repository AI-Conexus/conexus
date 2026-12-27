import type { CompanyId, DataRun, RunLogCode, RunLogLine } from '@conexus/contracts'
import { DAY_ZONE } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { CircleIcon, CircleXIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../platform/cn.ts'
import { runLogQuery } from '../api/queries.ts'

/** The codes that say the run failed, whose lines stand out. */
const FAILED: ReadonlySet<RunLogCode> = new Set([
  'RUN_UNEXPLAINED',
  'RESULT_NOT_WRITTEN',
  'SPEC_INVALID',
  'SECRET_NOT_WRITTEN',
  'REACH_REFUSED',
  'SOURCE_EMPTIED',
  'COLUMN_TYPE_CHANGED',
  'TREAT_SPEC_INVALID',
  'TREAT_SPEC_UNREAD',
  'TREAT_HELD',
  'TREAT_MODEL_FAILED',
  'TREAT_SWAP_FAILED',
  'PUBLISH_FAILED',
  'WRITE_FAILED',
  'UPDATE_FAILED',
  'TREAT_SWAP_BACK_FAILED',
  'TREAT_SWAP_RECOVERY_FAILED',
  'TREAT_COUNT_FAILED',
  'TREAT_ENGINE_FAILED',
])

/** The task's lines are read in Brasília time, to the second (card #2183, criterion 17). */
const TIME = new Intl.DateTimeFormat('pt-BR', {
  timeZone: DAY_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

/** Why a run fell, when it did: the run's own record, not the task's lines. */
export type RunFailure = Readonly<{ at: string; text: string }>

/** The table a line is about, as SQL names it; empty when it names none. */
function subjectOf({ fields }: RunLogLine): string {
  const named = fields.table ?? fields.model
  return named === undefined ? '' : String(named).replace('__', '.')
}

type Line = Readonly<{ at: string; text: string; failed: boolean }>

/**
 * "Registro": what the run's task wrote, a sentence per code, in the company's clock; a run that
 * fell ends with why, from the run's record, so a round no task wrote of says it too.
 */
export function RunLog(props: {
  companyId: CompanyId
  run: DataRun
  failures: readonly RunFailure[]
}) {
  const { t } = useTranslation('runs')
  const read = useQuery(runLogQuery(props.companyId, props.run))
  if (read.isPending) return null
  const written = read.data?.kind === 'LINES' ? read.data.lines : []
  const lines: Line[] = [
    ...written.map((line) => {
      const subject = subjectOf(line)
      const said = t(`log.codes.${line.code}`)
      return {
        at: line.at,
        text: subject === '' ? said : `${said} (${subject})`,
        failed: FAILED.has(line.code),
      }
    }),
    ...props.failures.map((failure) => ({ ...failure, failed: true })),
  ]
  return (
    <section className="flex flex-col gap-sm" aria-labelledby="run-log">
      <h3 id="run-log" className="text-label font-semibold">
        {t('log.title')}
      </h3>
      {written.length === 0 && <p className="text-label text-text-2">{t('log.unavailable')}</p>}
      {lines.length > 0 && (
        <ol className="flex flex-col gap-md">
          {lines.map((line, at) => (
            <li
              // The lines of a run are never reordered, and two may be equal.
              // biome-ignore lint/suspicious/noArrayIndexKey: a log has no other key
              key={at}
              data-failed={line.failed || undefined}
              className={cn('flex items-start gap-sm', line.failed && 'text-danger-text')}
            >
              {line.failed ? (
                <CircleXIcon aria-hidden="true" className="mt-xs size-4 shrink-0" />
              ) : (
                <CircleIcon aria-hidden="true" className="mt-xs size-4 shrink-0 text-text-2" />
              )}
              {/* The time is read first and drawn at the end of the line. */}
              <time
                className="order-last shrink-0 font-mono text-fact text-text-2"
                dateTime={line.at}
              >
                {TIME.format(new Date(line.at))}
              </time>
              <span className="min-w-0 flex-1 wrap-anywhere">{line.text}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
