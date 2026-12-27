import type { CompanyId, SavedQuery } from '@conexus/contracts'
import { QUERY_SQL_MAX } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { PlayIcon } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { useEffect, useRef } from 'react'
import { FormProvider, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { CodeField, useSchemaForm } from '../../../components/form.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { runQueryMutation } from '../api/queries.ts'
import { onEdit, written } from '../utils/edits.ts'
import { useMay } from '../utils/may.ts'
import type { TreatmentButton } from '../utils/treatment-button.ts'
import { Answered, Waiting } from './query-result.tsx'
import { SaveQuery } from './save-query.tsx'

const Written = z.object({ sql: z.string().max(QUERY_SQL_MAX) })

/** The most rows one read brings back (`ROWS_MAX` of the Hub's lake read): the button says it. */
const ROWS_SHOWN = 200

/** Off while there is nothing to run and while a query runs. */
function Run({ running, onRun }: { running: boolean; onRun: () => void }) {
  const { t } = useTranslation('queries')
  const sql: unknown = useWatch({ name: 'sql' })
  const empty = typeof sql !== 'string' || sql.trim() === ''
  return (
    <Button type="button" variant="primary" disabled={empty || running} onClick={onRun}>
      <PlayIcon aria-hidden="true" />
      {running ? t('query.running') : t('query.run', { count: ROWS_SHOWN })}
    </Button>
  )
}

/** The query a person writes, and under it what the lake answered the last time it ran. */
export function QueryForm(props: {
  companyId: CompanyId
  start: string
  saved: readonly SavedQuery[]
  treatmentButton: TreatmentButton
}) {
  const { companyId } = props
  const { t } = useTranslation('queries')
  const may = useMay()
  const run = useMutation(runQueryMutation(companyId))
  const form = useSchemaForm(Written, { sql: props.start })
  const sql = useWatch({ control: form.control, name: 'sql' })
  const field = useRef<HTMLTextAreaElement>(null)
  // Not a <form> element: a dialog drawn under it (Salvar) would pass its own submit up to it.
  const submit = form.handleSubmit(async ({ sql }) => run.mutate(sql))
  // A table of the panel writes its name where the cursor was; a recent query takes the whole text.
  useEffect(
    () =>
      onEdit((edit) => {
        if (edit.kind === 'start') return
        const current = form.getValues('sql')
        const input = field.current
        const replaced = edit.kind === 'replace'
        const next = written(
          current,
          {
            start: replaced ? 0 : (input?.selectionStart ?? current.length),
            end: replaced ? current.length : (input?.selectionEnd ?? current.length),
          },
          edit.text,
        )
        form.setValue('sql', next.value, { shouldDirty: true })
        input?.focus()
        input?.setSelectionRange(next.cursor, next.cursor)
      }),
    [form],
  )
  function runWithKeys(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
    event.preventDefault()
    if (sql.trim() === '' || run.isPending) return
    void submit()
  }
  const rows = run.isSuccess && run.data.answer.kind === 'ROWS' ? run.data.answer.rows.length : 0
  return (
    <>
      <div className="flex min-w-0 flex-col px-lg md:px-xl">
        {/* The query and what runs it are one card. */}
        <div className="flex min-w-0 flex-col gap-sm overflow-hidden rounded-object border border-transparent bg-raised shadow-1">
          <FormProvider {...form}>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Ctrl+Enter is the shortcut the Run button's hint names, caught where the text is typed. */}
            <div onKeyDown={runWithKeys}>
              <CodeField
                name="sql"
                label={t('query.label')}
                labelHidden
                flat
                maxLength={QUERY_SQL_MAX}
                placeholder={t('query.placeholder')}
                inputRef={field}
              />
            </div>
            {/* A button wider than a phone at 200% zoom wraps its words instead of the page (V18). */}
            <div className="flex flex-wrap items-center gap-sm px-sm pb-sm max-[15rem]:[&_button]:h-auto max-[15rem]:[&_button]:whitespace-normal">
              <Run running={run.isPending} onRun={() => void submit()} />
              <SaveQuery companyId={companyId} sql={sql} />
              {rows > 0 &&
                may.proposeTreatment &&
                props.treatmentButton({ sql, label: t('result.saveAsTreatment') })}
              <p className="flex flex-wrap items-center gap-xs text-label text-text-2">
                <kbd className="rounded-control bg-surface-3 px-xs font-mono text-eyebrow">
                  {t('query.keys')}
                </kbd>
                {t('query.hint')}
              </p>
            </div>
          </FormProvider>
        </div>
      </div>
      {/* What the lake answered takes the rest of the sheet, the grid edge to edge. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {run.isPending && (
          <div className="px-lg md:px-xl">
            <Skeleton className="h-48 w-full" />
          </div>
        )}
        {run.isError && !run.isPending && (
          <div className="px-lg md:px-xl">
            <ReadFailure text={sentenceOf(run.error)} onRetry={() => run.mutate(run.variables)} />
          </div>
        )}
        {run.isSuccess && <Answered answer={run.data.answer} ms={run.data.ms} />}
        {run.isIdle && <Waiting companyId={companyId} saved={props.saved} />}
      </div>
    </>
  )
}
