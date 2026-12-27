import type { CompanyDetail, Project } from '@conexus/contracts'
import { appHostOf, createProject, hostLabelOf, PROJECT_NAME_MAX_LENGTH } from '@conexus/contracts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  setWriteError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { useAttemptKey } from '../../../platform/attempt-key.ts'
import { HubFailure, sentenceOf, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { allProjectsQueryKey, sendProject } from '../api/queries.ts'

const UNCONFIRMED = unconfirmedText(
  i18n.t('projects:unconfirmed.creation'),
  i18n.t('projects:unconfirmed.retry'),
)
// The refusals the name is to blame for, shown on its field.
const ON_THE_NAME = {
  PROJECT_NAME_TAKEN: 'name',
  PROJECT_ADDRESS_TAKEN: 'name',
  PROJECT_NAME_NO_ADDRESS: 'name',
} as const
// The two refusals that leave no Project and say to try again, with the button that does.
const RETRYING = ['COMPANY_DATABASE_PREPARING', 'COMPANY_DATABASE_UNAVAILABLE']

/**
 * The name of the Projeto a request starts, typed after **Enviar** in the box's place, with the
 * app's address under it while it is typed. The first Project of a company waits for the company's
 * database, so the button says so while it does. The attempt key stays until the Hub settles the
 * outcome (web W24). Once the Projeto exists and `onCreated` failed, the name is `locked`: **Tentar
 * de novo** calls `onCreated` again with the same Projeto, and **Voltar** becomes **Abrir o
 * Projeto**, since the name never changes (decision 0024). The start page and the new-Projeto dialog
 * share it, each naming its own buttons.
 */
export function NameStep(props: {
  company: CompanyDetail
  databaseReady: boolean
  locked: string | null
  onCreated: (project: Project) => Promise<void>
  onBack: () => void
  onOpenProject: () => void
  idle: string
  back: string
}) {
  const { t } = useTranslation('projects')
  const router = useRouter()
  const queryClient = useQueryClient()
  const send = useMutation(sendProject)
  const attempt = useAttemptKey()
  const made = useRef<Project | null>(null)
  const form = useSchemaForm(createProject.input.body, { name: '' })
  const { company, locked } = props
  const label =
    company.nickname === null
      ? undefined
      : hostLabelOf({ name: form.watch('name'), nickname: company.nickname })

  useEffect(() => form.setFocus('name'), [form])

  async function submit(values: { name: string }) {
    try {
      made.current ??= (
        await attempt((attemptKey) =>
          send.mutateAsync({ params: { companyId: company.id }, body: values, attemptKey }),
        )
      ).project
      await props.onCreated(made.current)
    } catch (error) {
      if (!(error instanceof HubFailure)) setServerError(form, error)
      else if (error.code === 'NOT_FOUND') {
        // The company is gone for this person: the page reads again and shows what the Hub says.
        queryClient.removeQueries({ queryKey: allProjectsQueryKey(company.id) })
        await router.invalidate()
      } else if (RETRYING.includes(error.code)) {
        form.setError('root.server', { type: 'retry', message: sentenceOf(error) })
      } else setWriteError(form, error, UNCONFIRMED, ON_THE_NAME)
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <div className="flex w-full flex-col gap-sm">
        {locked === null ? (
          <TextField
            name="name"
            label={t('name.label')}
            type="text"
            autoComplete="off"
            invalid={t('name.rule', { projectNameMaxLength: PROJECT_NAME_MAX_LENGTH })}
          />
        ) : (
          <p className="flex flex-col gap-xs">
            <span className="text-label text-text-2">{t('name.label')}</span>
            <span className="text-text">{locked}</span>
          </p>
        )}
        {label && (
          <p className="flex flex-wrap gap-x-xs text-label text-text-2">
            {t('appAddressLabel')}
            <span className="break-all font-mono text-fact text-text">
              {appHostOf({ label, appsDomain: company.appsDomain })}
            </span>
          </p>
        )}
      </div>
      <FormAlert />
      <div className="flex flex-wrap gap-sm max-md:flex-col">
        {form.formState.errors.root?.server?.type === 'retry' && (
          <Button type="button" onClick={() => void form.handleSubmit(submit)()}>
            {t('retry')}
          </Button>
        )}
        <SubmitButton
          idle={locked === null ? props.idle : t('retry')}
          pending={props.databaseReady ? t('creating') : t('name.preparingDatabase')}
        />
        {locked === null ? (
          <Button type="button" onClick={props.onBack}>
            {props.back}
          </Button>
        ) : (
          <Button type="button" onClick={props.onOpenProject}>
            {t('name.openProject')}
          </Button>
        )}
      </div>
    </Form>
  )
}
