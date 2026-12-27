import type { CompanyId } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import type { ListedRow } from '../api/queries.ts'
import { cancelCompanyInvitation, cancelThroughLibrary } from '../api/queries.ts'

/** Cancels an open invitation once the person types its e-mail back (step 4.1). */
export function CancelInvitationForm({
  companyId,
  invitation,
  onClose,
}: {
  companyId: CompanyId
  invitation: Pick<ListedRow, 'id' | 'email' | 'revision'>
  onClose: () => void
}) {
  const { t } = useTranslation('identity')
  const viaHub = useMutation(cancelCompanyInvitation)
  const viaLibrary = useMutation(cancelThroughLibrary)
  const cancel = invitation.revision === undefined ? viaLibrary : viaHub
  const form = useSchemaForm(z.object({ email: z.literal(invitation.email) }), { email: '' })
  async function submit() {
    try {
      if (invitation.revision === undefined) {
        await viaLibrary.mutateAsync({ invitationId: invitation.id })
      } else {
        await viaHub.mutateAsync({
          params: { companyId, invitationId: invitation.id },
          body: { revision: invitation.revision },
        })
      }
      onClose()
    } catch (error) {
      setServerError(form, error)
    }
  }
  return (
    <Form form={form} onSubmit={submit}>
      <p className="break-all">{t('cancelInvite.prompt', { email: invitation.email })}</p>
      <TextField
        name="email"
        type="email"
        label={t('cancelInvite.emailLabel')}
        autoComplete="off"
        invalid={t('cancelInvite.emailMissing')}
      />
      <FormAlert />
      <SubmitButton
        idle={t('cancelInvite.confirm')}
        pending={t('cancelInvite.cancelling')}
        label={t('cancelInvite.confirmFor', { email: invitation.email })}
      />
      <Button
        type="button"
        aria-label={t('cancelInvite.backFor', { email: invitation.email })}
        disabled={cancel.isPending}
        onClick={onClose}
      >
        {t('back')}
      </Button>
    </Form>
  )
}
