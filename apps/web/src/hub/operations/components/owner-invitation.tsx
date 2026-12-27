import type { CompanyId, OwnerInvitation } from '@conexus/contracts'
import { Email } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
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
import { SectionTitle } from '../../../components/list.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { useAttemptKey } from '../../../platform/attempt-key.ts'
import { dayAndHour } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { CancelInvitationForm } from '../../identity/components/cancel-invitation-form.tsx'
import { inviteOwner, renewOwnerInvitation } from '../api/queries.ts'
import { fieldOf } from './client-fields.tsx'

const STATE = {
  PENDING: i18n.t('operations:state.awaiting'),
  EXPIRED: i18n.t('operations:state.expired'),
  DECLINED: i18n.t('operations:state.declined'),
  CANCELED: i18n.t('operations:state.canceled'),
} as const

/** "Convidar outro e-mail": a new first owner, once no invitation of an owner is live. */
function OtherEmailForm({ companyId, onDone }: { companyId: CompanyId; onDone: () => void }) {
  const { t } = useTranslation('operations')
  const send = useMutation({ ...inviteOwner, onSuccess: onDone })
  const attempt = useAttemptKey()
  const form = useSchemaForm(z.object({ email: Email }), { email: '' })

  async function submit({ email }: { email: Email }) {
    try {
      const body = { email, role: 'owner' } as const
      await attempt((attemptKey) => send.mutateAsync({ params: { companyId }, body, attemptKey }))
    } catch (error) {
      setServerError(form, error, fieldOf(error) === undefined ? undefined : 'email')
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="email"
        label={t('administratorEmail')}
        type="email"
        autoComplete="off"
        invalid={t('emailMissing')}
      />
      <FormAlert />
      <SubmitButton idle={t('invite.send')} pending={t('invite.sending')} />
      <Button type="button" disabled={send.isPending} onClick={onDone}>
        {t('back')}
      </Button>
    </Form>
  )
}

type Open = 'NONE' | 'CANCEL' | 'OTHER'

/** The first owner's invitation of a client still awaiting its administrator, and what to do. */
export function OwnerInvitationSection({
  companyId,
  invitation,
}: {
  companyId: CompanyId
  invitation: OwnerInvitation
}) {
  const { t } = useTranslation('operations')
  const renew = useMutation(renewOwnerInvitation)
  const reissue = useMutation(inviteOwner)
  const attempt = useAttemptKey()
  const [open, setOpen] = useState<Open>('NONE')
  const busy = renew.isPending || reissue.isPending
  const { state } = invitation
  const pendingOrExpired = state === 'PENDING' || state === 'EXPIRED'

  function sendAgain() {
    if (state === 'PENDING') {
      renew.mutate({
        params: { companyId, invitationId: invitation.id },
        body: { revision: invitation.revision },
      })
      return
    }
    const body = {
      email: invitation.email,
      role: 'owner',
      replaces: { id: invitation.id, revision: invitation.revision },
    } as const
    // The mutation owns the visible refusal.
    // biome-ignore lint/plugin: the mutation already shows the refusal, so nothing is left to log (C53)
    attempt((attemptKey) => reissue.mutateAsync({ params: { companyId }, body, attemptKey })).catch(
      () => undefined,
    )
  }

  return (
    <section className="flex flex-col gap-md">
      <SectionTitle>{t('invite.title')}</SectionTitle>
      <p className="break-all">{invitation.email}</p>
      <p className="text-label text-text-2">
        {STATE[state]}
        {pendingOrExpired &&
          t(state === 'PENDING' ? 'invite.expiresAt' : 'invite.expiredAt', {
            when: dayAndHour(invitation.expiresAt),
          })}
      </p>
      <div className="flex flex-wrap gap-md">
        {pendingOrExpired && (
          <Button disabled={busy || open !== 'NONE'} onClick={sendAgain}>
            {busy ? t('sending') : state === 'PENDING' ? t('invite.resend') : t('invite.again')}
          </Button>
        )}
        {pendingOrExpired && (
          <Button disabled={busy || open !== 'NONE'} onClick={() => setOpen('CANCEL')}>
            {t('invite.cancel')}
          </Button>
        )}
        {state !== 'PENDING' && (
          <Button disabled={busy || open !== 'NONE'} onClick={() => setOpen('OTHER')}>
            {t('invite.other')}
          </Button>
        )}
      </div>
      {open === 'CANCEL' && (
        <CancelInvitationForm
          companyId={companyId}
          invitation={invitation}
          onClose={() => setOpen('NONE')}
        />
      )}
      {open === 'OTHER' && <OtherEmailForm companyId={companyId} onDone={() => setOpen('NONE')} />}
      {(renew.isError || reissue.isError) && (
        <Alert tone="danger">{sentenceOf(renew.error ?? reissue.error)}</Alert>
      )}
    </section>
  )
}
