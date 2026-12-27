import type { AppEntry, AppInvitationView, InvitationView } from '@conexus/contracts'
import { createInvitationPassword } from '@conexus/contracts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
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
import type { EntryState } from '../../../components/layouts/entry/entry-scene.ts'
import { useEntryArt } from '../../../components/layouts/entry/entry-scene.ts'
import { PageHeader } from '../../../components/page-header.tsx'
import { NotFound } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import { failureAction } from '../../../platform/failure-sentence.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { roleLabel } from '../../../platform/role-label.ts'
import {
  acceptCompanyInvitation,
  acceptReceivedInvitation,
  createCompanyPassword,
  createReceivedPassword,
  declineCompanyInvitation,
  declineReceivedInvitation,
  sessionQuery,
  signOut,
} from '../api/queries.ts'

const entryRoute = getRouteApi('/_public/invitations/$invitationId')
/** The company's invitation and an app's share this link; the Hub answers whichever it names. */
type Shown = Exclude<InvitationView | AppInvitationView, { kind: 'JOINED' }>
const PasswordForm = createInvitationPassword.input.body
  .omit({ revision: true })
  .extend({ confirm: z.string() })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: i18n.t('identity:passwordsDiffer'),
  })
type OpenInvitation = Extract<Shown, { kind: 'NEW' | 'HAS_PASSWORD' | 'INVITED' }>

/** What the invitation gives, in one sentence: an app of the company, or a place in it. */
function invitationTitle(invitation: OpenInvitation): string {
  const { inviterName, company } = invitation
  if ('app' in invitation)
    return i18n.t('identity:invitation.toApp', {
      inviterName,
      projectName: invitation.app.projectName,
      name: company.name,
    })
  if (invitation.firstOwner)
    return i18n.t('identity:invitation.toOwn', { inviterName, name: company.name })
  const as =
    invitation.role === null
      ? ''
      : i18n.t('identity:invitation.asRole', { role: roleLabel(invitation.role) })
  return i18n.t('identity:invitation.toCompany', { inviterName, name: company.name, as })
}

/** The app is another address, so the browser leaves the Hub for it (step 18). */
function openApp(app: AppEntry) {
  globalThis.location.assign(`https://${app.address}/`)
}

function InvitationPassword(props: {
  invitation: Extract<Shown, { kind: 'NEW' }>
  onCreated: () => void
}) {
  const { t } = useTranslation('identity')
  const { invitationId } = entryRoute.useParams()
  const queryClient = useQueryClient()
  const router = useRouter()
  const viaHub = useMutation(createReceivedPassword)
  const viaLibrary = useMutation(createCompanyPassword)
  const form = useSchemaForm(PasswordForm, { name: '', password: '', confirm: '' }, 'onBlur')
  async function submit(values: z.output<typeof PasswordForm>) {
    try {
      const { invitation } = props
      if ('revision' in invitation) {
        await viaHub.mutateAsync({
          params: { invitationId },
          body: { name: values.name, password: values.password, revision: invitation.revision },
        })
      } else {
        await viaLibrary.mutateAsync({ invitationId, name: values.name, password: values.password })
      }
    } catch (error) {
      setServerError(form, error)
      return
    }
    props.onCreated()
    queryClient.removeQueries({ queryKey: sessionQuery.queryKey })
    await queryClient.invalidateQueries()
    await router.invalidate({ sync: true })
  }
  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="name"
        label={t('name')}
        type="text"
        autoComplete="name"
        invalid={t('invitation.nameMissing')}
      />
      <TextField
        name="password"
        label={t('password')}
        type="password"
        autoComplete="new-password"
        invalid={t('invitation.passwordLength')}
        reveal="password"
      />
      <p className="text-text-2">{t('invitation.passwordHint')}</p>
      <TextField
        name="confirm"
        label={t('invitation.confirmPassword')}
        type="password"
        autoComplete="new-password"
        invalid={t('passwordsDiffer')}
        reveal="confirmation"
      />
      <FormAlert />
      <SubmitButton idle={t('invitation.createPassword')} pending={t('creating')} />
    </Form>
  )
}

function InvitationActions({
  invitation,
  onAccepting,
}: {
  invitation: OpenInvitation
  onAccepting: (accepting: boolean) => void
}) {
  const { t } = useTranslation('identity')
  const { invitationId } = entryRoute.useParams()
  const router = useRouter()
  const accept = useMutation({
    ...acceptReceivedInvitation,
    onSuccess: ({ company, app }) => {
      if (app !== undefined) return openApp(app)
      return router.navigate({ to: '/companies/$companyId', params: { companyId: company.id } })
    },
  })
  const acceptOwn = useMutation({
    ...acceptCompanyInvitation,
    onSuccess: (companyId) =>
      companyId === undefined
        ? router.invalidate({ sync: true })
        : router.navigate({ to: '/companies/$companyId', params: { companyId } }),
  })
  const decline = useMutation({
    ...declineReceivedInvitation,
    onSuccess: () => router.invalidate({ sync: true }),
  })
  const declineOwn = useMutation({
    ...declineCompanyInvitation,
    onSuccess: () => router.invalidate({ sync: true }),
  })
  const form = useForm()
  async function submit(kind: 'ACCEPT' | 'DECLINE') {
    onAccepting(kind === 'ACCEPT')
    try {
      if ('revision' in invitation) {
        const input = { params: { invitationId }, body: { revision: invitation.revision } }
        if (kind === 'ACCEPT') await accept.mutateAsync(input)
        else await decline.mutateAsync(input)
      } else if (kind === 'ACCEPT') await acceptOwn.mutateAsync({ invitationId })
      else await declineOwn.mutateAsync({ invitationId })
    } catch (error) {
      onAccepting(false)
      setServerError(form, error)
    }
  }
  const pending =
    accept.isPending || decline.isPending || acceptOwn.isPending || declineOwn.isPending
  return (
    <Form form={form} onSubmit={() => submit('ACCEPT')}>
      <FormAlert />
      <div className="flex flex-wrap gap-md">
        {invitation.kind === 'INVITED' && (
          <Button type="submit" variant="primary" disabled={pending}>
            {accept.isPending || acceptOwn.isPending
              ? t('invitation.accepting')
              : t('invitation.accept')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => void submit('DECLINE')}
        >
          {decline.isPending || declineOwn.isPending
            ? t('invitation.declining')
            : t('invitation.decline')}
        </Button>
      </div>
    </Form>
  )
}

function OtherSession({ signedInAs }: { signedInAs: string }) {
  const { t } = useTranslation('identity')
  const queryClient = useQueryClient()
  const router = useRouter()
  const send = useMutation({
    ...signOut,
    onSuccess: async () => {
      queryClient.clear()
      await router.invalidate({ sync: true })
    },
  })
  return (
    <>
      <PageHeader title={t('invitation.otherEmail')} />
      <p className="text-text">{t('invitation.signedInAs', { signedInAs })}</p>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
      <Button disabled={send.isPending} onClick={() => send.mutate(undefined)}>
        {send.isPending ? t('signingOut') : t('invitation.signOutAndOpen')}
      </Button>
    </>
  )
}

const CLOSED = {
  EXPIRED: i18n.t('identity:invitation.expired'),
  ACCEPTED: i18n.t('identity:invitation.used'),
  DECLINED: i18n.t('identity:invitation.declined'),
  CANCELED: i18n.t('identity:invitation.canceled'),
}

/** A link that no longer works says who to ask for another, and leads back to sign-in. */
function Closed({ state }: { state: keyof typeof CLOSED }) {
  const { t } = useTranslation('identity')
  return (
    <>
      <PageHeader
        title={CLOSED[state]}
        {...(state !== 'ACCEPTED' && {
          description: <p className="text-text-2">{failureAction('INVITATION_CLOSED')}</p>,
        })}
      />
      <Link to="/login" className={buttonVariants()}>
        {t('forgot.backToSignIn')}
      </Link>
    </>
  )
}

/** The two pieces: apart while there is something to do, joined once it is done, dark when dead. */
function inviteArt(kind: Shown['kind'] | 'JOINED', accepting: boolean): EntryState {
  if (kind === 'CLOSED') return 'off'
  if (kind === 'JOINED' || accepting) return 'joined'
  return kind === 'INVITED' ? 'near' : 'base'
}

/** What a link whose reader already has it shows: the company's, or the app's. */
function Joined(props: {
  invitation: Extract<InvitationView | AppInvitationView, { kind: 'JOINED' }>
}) {
  const { t } = useTranslation('identity')
  const { invitation } = props
  if ('app' in invitation) {
    return (
      <>
        <PageHeader
          title={t('invitation.alreadyUsesApp', { projectName: invitation.app.projectName })}
        />
        <a href={`https://${invitation.app.address}/`} className={buttonVariants()}>
          {t('invitation.openApp')}
        </a>
      </>
    )
  }
  return (
    <>
      <PageHeader title={t('invitation.alreadyMember', { name: invitation.company.name })} />
      <Link
        to="/companies/$companyId"
        params={{ companyId: invitation.company.id }}
        className={buttonVariants()}
      >
        {t('invitation.openCompany')}
      </Link>
    </>
  )
}

export function InvitationEntry() {
  const { t } = useTranslation('identity')
  const { invitationId } = entryRoute.useParams()
  const { invitation } = entryRoute.useLoaderData()
  const [createdFor, setCreatedFor] = useState<string>()
  const [accepting, setAccepting] = useState(false)
  const created =
    createdFor === invitationId && (invitation.kind === 'NEW' || invitation.kind === 'INVITED')
  useEntryArt('invite', inviteArt(invitation.kind, accepting))
  let content: ReactNode
  switch (invitation.kind) {
    case 'CLOSED':
      content = <Closed state={invitation.state} />
      break
    case 'OTHER':
      content = <OtherSession signedInAs={invitation.signedInAs} />
      break
    case 'JOINED':
      content = <Joined invitation={invitation} />
      break
    case 'NEW':
    case 'HAS_PASSWORD':
    case 'INVITED':
      content = (
        <>
          <PageHeader title={invitationTitle(invitation)} />
          <p className="text-text-2">
            {t('invitation.validUntil', { expiresAt: dayAndHour(invitation.expiresAt) })}
          </p>
          {invitation.kind === 'NEW' && (
            <InvitationPassword
              invitation={invitation}
              onCreated={() => setCreatedFor(invitationId)}
            />
          )}
          {invitation.kind === 'HAS_PASSWORD' && (
            <Link
              to="/login"
              search={{ redirect: `/invitations/${invitationId}` }}
              className={buttonVariants({ variant: 'primary' })}
            >
              {t('signIn')}
            </Link>
          )}
          <InvitationActions invitation={invitation} onAccepting={setAccepting} />
        </>
      )
      break
    default:
      content = invitation satisfies never
  }
  return (
    <section className="flex w-full flex-col items-start gap-lg">
      {created && <Notice>{t('invitation.passwordCreated')}</Notice>}
      {created && invitation.kind === 'NEW' ? null : content}
    </section>
  )
}

export function InvitationNotFound() {
  const { t } = useTranslation('identity')
  useEntryArt('support', 'off')
  return <NotFound hint={t('invitation.checkAddress')} />
}
