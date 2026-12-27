import { Email } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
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
import { useEntryArt } from '../../../components/layouts/entry/entry-scene.ts'
import { PageHeader } from '../../../components/page-header.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { HubFailure } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { requestRecovery } from '../api/queries.ts'

const RECOVERY = z.object({ email: Email })
const SENT = i18n.t('identity:forgot.sent')

/** Quiet under the form; a plain button once it is all there is to do. */
function BackToSignIn({ variant }: { variant: 'ghost' | 'default' }) {
  const { t } = useTranslation('identity')
  return (
    <Link to="/login" className={buttonVariants({ variant })}>
      {t('forgot.backToSignIn')}
    </Link>
  )
}

/**
 * The answer is the same whether or not an account exists, so anything but the limit on requests
 * (the one failure with a sentence and no library code) reads as sent: a cut or a 502 or 503 would otherwise tell the two apart.
 */
export function ForgotPasswordForm() {
  const { t } = useTranslation('identity')
  const send = useMutation(requestRecovery)
  const form = useSchemaForm(RECOVERY, { email: '' })
  const [sent, setSent] = useState(false)

  useEntryArt('support', sent ? 'ok' : form.formState.isSubmitting ? 'work' : 'base')

  async function submit(values: { email: string }) {
    try {
      await send.mutateAsync(values)
    } catch (error) {
      if (error instanceof HubFailure && error.authCode === undefined && error.text !== undefined) {
        setServerError(form, error)
        return
      }
    }
    setSent(true)
  }

  if (sent) {
    return (
      <section className="flex w-full flex-col gap-lg">
        <PageHeader title={t('forgot.checkEmail')} />
        <Notice>{SENT}</Notice>
        <BackToSignIn variant="default" />
      </section>
    )
  }
  return (
    <section className="flex w-full flex-col gap-lg">
      <PageHeader
        title={t('forgot.title')}
        description={<p className="text-text-2">{t('forgot.text')}</p>}
      />
      <Form form={form} onSubmit={submit}>
        <TextField
          name="email"
          label={t('email')}
          type="email"
          autoComplete="username"
          invalid={t('emailMissing')}
        />
        <FormAlert />
        <SubmitButton idle={t('forgot.send')} pending={t('sending')} />
      </Form>
      <BackToSignIn variant="ghost" />
    </section>
  )
}
