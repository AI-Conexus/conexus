import type { CompanyId, Project } from '@conexus/contracts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import {
  Form,
  FormAlert,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { keepsAttemptKey } from '../../../platform/attempt-key.ts'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { HubFailure, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { projectQuery, sendProjectDeletion } from '../api/queries.ts'

const UNCONFIRMED = unconfirmedText(
  i18n.t('projects:unconfirmed.deletion'),
  i18n.t('projects:unconfirmed.seeList'),
)

/** The confirm button: off until the typed name is the Project's, so Enter cannot confirm without it. */
function Confirm({ ready, pending }: { ready: boolean; pending: boolean }) {
  const { t } = useTranslation('projects')
  return (
    <Button type="submit" variant="danger-confirm" disabled={!ready || pending}>
      {pending ? t('deleting') : t('delete.project')}
    </Button>
  )
}

function DeleteForm(props: { companyId: CompanyId; project: Project; onCancel: () => void }) {
  const { t } = useTranslation('projects')
  const { companyId, project } = props
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const queryClient = useQueryClient()
  const send = useMutation(sendProjectDeletion)
  const form = useSchemaForm(z.object({ name: z.literal(project.name) }), { name: '' })
  const ready = form.watch('name') === project.name

  // The Project is gone, deleted now or before: its page leaves, and the list's loader reads it fresh.
  async function leave(notice?: 'deleted') {
    await router.navigate({ to: '/$company/projects', params: { company }, search: { notice } })
    queryClient.removeQueries({ queryKey: projectQuery(companyId, project.id).queryKey })
  }

  async function submit({ name }: { name: string }) {
    try {
      await send.mutateAsync({ params: { companyId, projectId: project.id }, body: { name } })
      await leave('deleted')
    } catch (error) {
      if (!(error instanceof HubFailure)) setServerError(form, error)
      else if (error.code === 'NOT_FOUND') await leave()
      else if (error.code === 'PROJECT_NAME_MISMATCH') setServerError(form, error, 'name')
      else if (keepsAttemptKey(error))
        form.setError('root.server', { type: 'server', message: UNCONFIRMED })
      else setServerError(form, error)
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="name"
        label={t('delete.typeName')}
        type="text"
        autoComplete="off"
        invalid={failurePhrase('PROJECT_NAME_MISMATCH')}
      />
      <FormAlert />
      <Confirm ready={ready} pending={send.isPending} />
      <Button type="button" disabled={send.isPending} onClick={props.onCancel}>
        {t('cancel')}
      </Button>
    </Form>
  )
}

/**
 * "Apagar Projeto": the person types the Project's name to confirm. Closing while it deletes does
 * not undo it.
 */
export function DeleteProjectDialog(props: { companyId: CompanyId; project: Project }) {
  const { t } = useTranslation('projects')
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant="danger" />}>
        {t('delete.project')}
      </AlertDialogTrigger>
      <AlertDialogContent
        title={t('delete.title', { name: props.project.name })}
        description={t('delete.text')}
      >
        <DeleteForm {...props} onCancel={() => setOpen(false)} />
      </AlertDialogContent>
    </AlertDialog>
  )
}
