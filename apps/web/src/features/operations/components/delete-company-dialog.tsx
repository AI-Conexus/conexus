import type { CompanyRecord } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Form, FormAlert, setServerError, TextField } from '../../../components/form.tsx'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { failurePhrase } from '../../../lib/failure-sentence.ts'
import { HubFailure, unconfirmedText } from '../../../lib/hub.ts'
import { i18n } from '../../../lib/i18n.ts'
import { sendDeletion } from '../api/queries.ts'
import { useLeaveCompany } from '../utils/leave-company.ts'
import { undecided, useNameConfirmation } from './company-fields.tsx'

const UNCONFIRMED = unconfirmedText(
  i18n.t('operations:unconfirmed.deletion'),
  i18n.t('operations:unconfirmed.seeListFirst'),
)
const LOST = i18n.t('operations:delete.warning')

/** The confirm button: off until the typed name is the company's, so Enter cannot confirm without it. */
function Confirm({ ready, pending }: { ready: boolean; pending: boolean }) {
  const { t } = useTranslation('operations')
  return (
    <Button type="submit" variant="danger-confirm" disabled={!ready || pending}>
      {pending ? t('deleting') : t('delete.client')}
    </Button>
  )
}

function DeleteForm({ company, onCancel }: { company: CompanyRecord; onCancel: () => void }) {
  const { t } = useTranslation('operations')
  const leave = useLeaveCompany(company.companyId)
  const send = useMutation(sendDeletion)
  const { form, ready } = useNameConfirmation(company.name)

  async function submit({ name }: { name: string }) {
    const body = { name, revision: company.revision }
    try {
      await send.mutateAsync({ params: { companyId: company.companyId }, body })
      await leave('deleted')
    } catch (error) {
      if (error instanceof HubFailure && error.code === 'CLIENT_DELETION_PENDING') {
        // The company is marked now: the page reads again (the write's central invalidation) and offers to finish.
        onCancel()
      } else if (undecided(error))
        form.setError('root.server', { type: 'server', message: UNCONFIRMED })
      else if (!(error instanceof HubFailure)) setServerError(form, error)
      else if (error.code === 'NOT_FOUND') await leave('gone')
      else if (error.code === 'CLIENT_NAME_MISMATCH') setServerError(form, error, 'name')
      else if (error.code === 'CLIENT_STALE') {
        form.setError('root.server', { type: 'server', message: failurePhrase('CLIENT_STALE') })
      } else setServerError(form, error)
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="name"
        label={t('delete.typeName')}
        type="text"
        autoComplete="off"
        invalid={failurePhrase('CLIENT_NAME_MISMATCH')}
      />
      <FormAlert />
      <Confirm ready={ready} pending={send.isPending} />
      <Button type="button" disabled={send.isPending} onClick={onCancel}>
        {t('cancel')}
      </Button>
    </Form>
  )
}

/**
 * "Apagar cliente": the operator types the company's name to confirm, and the Hub deletes it at the
 * revision this page read (code C38). Closing while it deletes does not undo it.
 */
export function DeleteCompanyDialog({ company }: { company: CompanyRecord }) {
  const { t } = useTranslation('operations')
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant="danger" />}>
        {t('delete.client')}
      </AlertDialogTrigger>
      <AlertDialogContent title={t('delete.title', { name: company.name })} description={LOST}>
        <DeleteForm company={company} onCancel={() => setOpen(false)} />
      </AlertDialogContent>
    </AlertDialog>
  )
}
