import { APP_OPEN_PATH, Email, PASSWORD_LENGTH } from '@conexus/contracts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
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
import { failureAction, failurePhrase } from '../../../platform/failure-sentence.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sessionQuery, signIn } from '../api/queries.ts'

const SIGN_IN = z.object({ email: Email, password: z.string().min(1).max(PASSWORD_LENGTH.max) })

const ANY_ORIGIN = 'https://conexus.invalid'

/** A return address is a path on this origin, never another site (security S24, web W16). */
export const SameOriginPath = z
  .string()
  .refine(
    (path) =>
      path.startsWith('/') &&
      !path.startsWith('//') &&
      !path.includes('\\') &&
      new URL(path, ANY_ORIGIN).origin === ANY_ORIGIN,
  )

/**
 * Where a signed-in person goes on: the Hub answers the app-open handoff itself and sends the
 * browser on to the app, so that one is loaded, not routed.
 */
export function goBack(back: string) {
  return new URL(back, ANY_ORIGIN).pathname === APP_OPEN_PATH
    ? { href: back, reloadDocument: true }
    : { href: back }
}

type SignInReason = 'signed-out' | 'session-ended' | 'password-set' | 'password-changed'

const NOTICES: Record<SignInReason, string> = {
  'signed-out': i18n.t('identity:signInForm.signedOut'),
  get 'session-ended'() {
    return `${failurePhrase('SESSION_REQUIRED')} ${failureAction('SESSION_REQUIRED')}`
  },
  'password-set': i18n.t('identity:signInForm.passwordSet'),
  'password-changed': i18n.t('identity:signInForm.passwordChanged'),
}

// base-ui's select keeps a hidden `aria-hidden` input that hands focus to its trigger.
const TEXT_FIELD =
  'main textarea, main input:not([aria-hidden=true]):is(:not([type]), [type=text], [type=email], [type=search], [type=password], [type=tel], [type=url], [type=number])'

/**
 * The form unmounts when the person signs in, which drops focus to the page body; the new page's
 * first text field takes it, or its title when it has none (#32-4). The router emits `onRendered`
 * once the destination is committed to the DOM, however late its loader resolves.
 */
function focusWhenRendered(router: ReturnType<typeof useRouter>): () => void {
  const stop = router.subscribe('onRendered', () => {
    stop()
    const field = document.querySelector<HTMLElement>(TEXT_FIELD)
    const target = field ?? document.querySelector<HTMLElement>('main h1')
    if (target) {
      if (!field) target.tabIndex = -1
      target.focus()
    }
  })
  return stop
}

export function SignInForm(props: {
  reason: SignInReason | undefined
  redirect: string | undefined
  email?: string
}) {
  const { t } = useTranslation('identity')
  const queryClient = useQueryClient()
  const router = useRouter()
  const send = useMutation(signIn)
  const form = useSchemaForm(SIGN_IN, { email: props.email ?? '', password: '' })

  const { isSubmitting, errors } = form.formState
  useEntryArt(
    'mark',
    isSubmitting ? 'work' : errors.root?.server ? 'error' : 'base',
    // A session that ended brings the person back in the middle of work: nothing moves.
    props.reason === 'session-ended',
  )

  async function submit(values: z.output<typeof SIGN_IN>) {
    try {
      await send.mutateAsync(values)
    } catch (error) {
      setServerError(form, error)
      return
    }
    // The guard reads the session with ensureQueryData, which would return the cached "nobody"
    // (web W28).
    queryClient.removeQueries({ queryKey: sessionQuery.queryKey })
    const back = goBack(props.redirect ?? '/')
    if (back.reloadDocument) {
      await router.navigate(back)
      return
    }
    await router.invalidate()
    const stop = focusWhenRendered(router)
    try {
      await router.navigate(back)
    } catch (error) {
      stop()
      throw error
    }
  }

  return (
    <section className="flex w-full flex-col gap-lg">
      {props.reason && <Notice>{NOTICES[props.reason]}</Notice>}
      <PageHeader
        title={t('signInForm.title')}
        description={<p className="text-text-2">{t('signInForm.text')}</p>}
      />
      <Form form={form} onSubmit={submit}>
        <TextField
          name="email"
          label={t('email')}
          type="email"
          autoComplete="username"
          invalid={t('emailMissing')}
        />
        <TextField
          name="password"
          label={t('password')}
          type="password"
          autoComplete="current-password"
          invalid={t('signInForm.passwordMissing')}
        />
        <FormAlert />
        <SubmitButton idle={t('signIn')} pending={t('signInForm.signingIn')} />
      </Form>
      <Link to="/forgot-password" className={buttonVariants({ variant: 'ghost' })}>
        {t('forgot.title')}
      </Link>
    </section>
  )
}
