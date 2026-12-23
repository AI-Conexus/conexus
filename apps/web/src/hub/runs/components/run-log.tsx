import type { CompanyId, DataRun, RunLogCode, RunLogLine } from '@conexus/hub-api'
import { DAY_ZONE } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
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

/** The table a line is about, as SQL names it; empty when it names none. */
function subjectOf({ fields }: RunLogLine): string {
  const named = fields.table ?? fields.model
  return named === undefined ? '' : String(named).replace('__', '.')
}

/** "Registro": what the run's task wrote, a sentence per code, in the company's clock. */
export function RunLog({ companyId, run }: { companyId: CompanyId; run: DataRun }) {
  const { t } = useTranslation('runs')
  const read = useQuery(runLogQuery(companyId, run))
  if (read.isPending) return null
  const lines = read.data?.kind === 'LINES' ? read.data.lines : null
  return (
    <section className="flex flex-col gap-sm" aria-labelledby="run-log">
      <h3 id="run-log" className="text-label font-semibold">
        {t('log.title')}
      </h3>
      {lines === null || lines.length === 0 ? (
        <p className="text-label text-text-2">{t('log.unavailable')}</p>
      ) : (
        <ol className="flex flex-col overflow-hidden rounded-card bg-surface-3 py-sm font-mono text-fact">
          {lines.map((line, at) => {
            const subject = subjectOf(line)
            return (
              <li
                // The lines of a run are never reordered, and two may be equal.
                // biome-ignore lint/suspicious/noArrayIndexKey: a log has no other key
                key={at}
                data-failed={FAILED.has(line.code) || undefined}
                className={cn(
                  'flex gap-md px-md py-xs',
                  FAILED.has(line.code) && 'bg-danger/10 text-danger-text',
                )}
              >
                <time className="shrink-0 text-text-2" dateTime={line.at}>
                  {TIME.format(new Date(line.at))}
                </time>
                <span className="min-w-0 wrap-anywhere">
                  {t(`log.codes.${line.code}`)}
                  {subject === '' ? '' : ` (${subject})`}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
