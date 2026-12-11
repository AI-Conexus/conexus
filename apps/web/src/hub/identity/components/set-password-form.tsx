import { PASSWORD_LENGTH } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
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
import { PageHeader } from '../../../components/page-header.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { AUTH_FAILURES } from '../../../platform/auth-failures.ts'
import { HubFailure } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { choosePassword } from '../api/queries.ts'

const PASSWORD = z
  .object({
    password: z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max),
    confirmation: z.string(),
  })
  .refine((values) => values.password === values.confirmation, { path: ['confirmation'] })
const DIFFERENT = i18n.t('identity:passwordsDiffer')
const CHOOSE = i18n.t('identity:setPassword.choose', { min: PASSWORD_LENGTH.min })
const TOO_SHORT = i18n.t('identity:setPassword.needs', { min: PASSWORD_LENGTH.min })
const LINK_INVALID = `${AUTH_FAILURES.INVALID_TOKEN.phrase} ${AUTH_FAILURES.INVALID_TOKEN.action}`

/** The first person's link and a recovery's differ only in the words and in where the person goes next. */
export type PasswordLinkKind = 'first' | 'recovery'

function AskAgain({ variant }: { variant: 'primary' | 'default' }) {
  const { t } = useTranslation('identity')
  return (
    <Link to="/forgot-password" className={buttonVariants({ variant })}>
      {t('setPassword.askAnother')}
    </Link>
  )
}

/** A link that cannot be used again: nothing to fill in, only the way to a new one. */
function DeadLink() {
  return (
    <section className="flex w-full flex-col gap-lg">
      <Alert tone="danger">{LINK_INVALID}</Alert>
      <AskAgain variant="primary" />
    </section>
  )
}

function Heading({ kind }: { kind: PasswordLinkKind }) {
  const { t } = useTranslation('identity')
  return (
    <PageHeader
      title={kind === 'recovery' ? t('setPassword.newTitle') : t('setPassword.firstTitle')}
      description={<p className="text-text-2">{CHOOSE}</p>}
    />
  )
}

/**
 * `token` is the one from the link's fragment; without one the link cannot be used. `redirect` is
 * where the person goes after signing in with the new password.
 */
export function SetPasswordForm(props: {
  token: string | undefined
  kind: PasswordLinkKind
  redirect: string | undefined
}) {
  if (props.token !== undefined) {
    return <ChoosePassword token={props.token} kind={props.kind} redirect={props.redirect} />
  }
  return <DeadLink />
}

function ChoosePassword(props: {
  token: string
  kind: PasswordLinkKind
  redirect: string | undefined
}) {
  const { t } = useTranslation('identity')
  const router = useRouter()
  const send = useMutation(choosePassword)
  const form = useSchemaForm(PASSWORD, { password: '', confirmation: '' })
  const [linkLost, setLinkLost] = useState(false)

  async function submit({ password }: { password: string }) {
    try {
      await send.mutateAsync({ token: props.token, newPassword: password })
    } catch (error) {
      setLinkLost(error instanceof HubFailure && error.authCode === 'INVALID_TOKEN')
      setServerError(form, error)
      return
    }
    const reason = props.kind === 'recovery' ? 'password-changed' : 'password-set'
    await router.navigate({ to: '/login', search: { reason, redirect: props.redirect } })
  }

  if (linkLost) return <DeadLink />
  return (
    <section className="flex w-full flex-col gap-lg">
      <Heading kind={props.kind} />
      <Form form={form} onSubmit={submit}>
        <TextField
          name="password"
          label={t('password')}
          type="password"
          autoComplete="new-password"
          invalid={TOO_SHORT}
        />
        <TextField
          name="confirmation"
          label={t('setPassword.repeat')}
          type="password"
          autoComplete="new-password"
          invalid={DIFFERENT}
        />
        <FormAlert />
        <SubmitButton idle={t('setPassword.create')} pending={t('creating')} />
      </Form>
    </section>
  )
}
