import type { CompanyId } from '@conexus/hub-api'
import { QUERY_SQL_MAX } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { CodeField, Form, useSchemaForm } from '../../../components/form.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { runQueryMutation } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import type { TreatmentButton } from '../utils/treatment-button.ts'
import { Answer } from './answer.tsx'
import { QueryRows } from './query-rows.tsx'
import { SaveQuery } from './save-query.tsx'

const Written = z.object({ sql: z.string().max(QUERY_SQL_MAX) })

/** Off while there is nothing to run and while a query runs. */
function Run({ running }: { running: boolean }) {
  const { t } = useTranslation('explorer')
  const sql: unknown = useWatch({ name: 'sql' })
  const empty = typeof sql !== 'string' || sql.trim() === ''
  return (
    <Button type="submit" variant="primary" className="self-start" disabled={empty || running}>
      {running ? t('query.running') : t('query.run')}
    </Button>
  )
}

/** The query a person writes, and under it what the lake answered the last time it ran. */
export function QueryForm(props: {
  companyId: CompanyId
  start: string
  treatmentButton: TreatmentButton
}) {
  const { companyId } = props
  const { t } = useTranslation('explorer')
  const may = useMay()
  const run = useMutation(runQueryMutation(companyId))
  const form = useSchemaForm(Written, { sql: props.start })
  const sql = useWatch({ control: form.control, name: 'sql' })
  return (
    <div className="flex min-w-0 flex-col gap-lg">
      <Form form={form} onSubmit={async ({ sql }) => run.mutate(sql)}>
        <CodeField name="sql" label={t('query.label')} maxLength={QUERY_SQL_MAX} />
        <Run running={run.isPending} />
      </Form>
      {run.isError && !run.isPending && (
        <ReadFailure text={sentenceOf(run.error)} onRetry={() => run.mutate(run.variables)} />
      )}
      {run.isSuccess && (
        <Answer
          answer={run.data.answer}
          ms={run.data.ms}
          verb="QUERY"
          label={t('query.label')}
          show={(rows) => (
            <QueryRows
              label={t('query.label')}
              rows={rows}
              actions={
                // An emptied field has nothing to keep.
                sql.trim() !== '' && (
                  <>
                    <SaveQuery companyId={companyId} sql={sql} />
                    {may.proposeTreatment &&
                      props.treatmentButton({ sql, label: t('result.saveAsTreatment') })}
                  </>
                )
              }
            />
          )}
        />
      )}
    </div>
  )
}
