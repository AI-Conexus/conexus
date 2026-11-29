import type { AppEntry, AppInvitationView, InvitationView } from '@conexus/hub-api'
import { createInvitationPassword, roleLabel } from '@conexus/hub-api'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { sentenceOf } from '../../platform/hub.ts'
import { Alert } from '../../ui/alert.tsx'
import { Button, buttonVariants } from '../../ui/button.tsx'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../ui/form.tsx'
import { PageTitle } from '../../ui/list.tsx'
import { Notice } from '../../ui/notice.tsx'
import { NotFound } from '../../ui/states.tsx'
import {
  acceptReceivedAppInvitation,
  acceptReceivedInvitation,
  createReceivedAppPassword,
  createReceivedPassword,
  declineReceivedAppInvitation,
  declineReceivedInvitation,
  sessionQuery,
  signOut,
} from './queries.ts'

const entryRoute = getRouteApi('/_public/invitations/$invitationId')
const appEntryRoute = getRouteApi('/_public/app-invitations/$invitationId')
/** The company's invitation and an app's share this screen; each has its own link and calls. */
type Kind = 'COMPANY' | 'APP'
type Shown = Exclude<InvitationView | AppInvitationView, { kind: 'JOINED' }>
const PasswordForm = createInvitationPassword.input.body
  .omit({ revision: true })
  .extend({ confirm: z.string() })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'As senhas não são iguais.',
  })
type OpenInvitation = Extract<Shown, { kind: 'NEW' | 'HAS_PASSWORD' | 'INVITED' }>

/** What the invitation gives, in one sentence: an app of the company, or a place in it. */
function invitationTitle(invitation: OpenInvitation): string {
  const { inviterName, company } = invitation
  if ('app' in invitation)
    return `${inviterName} convidou você para usar o app ${invitation.app.projectName}, da ${company.name}.`
  if (invitation.firstOwner)
    return `${inviterName} convidou você para ser o primeiro dono de ${company.name}.`
  const as = invitation.role === null ? '' : ` como ${roleLabel(invitation.role)}`
  return `${inviterName} convidou você para ${company.name}${as}.`
}

/** The app is another address, so the browser leaves the Hub for it (step 18). */
function openApp(app: AppEntry) {
  globalThis.location.assign(`https://${app.address}/`)
}

function InvitationPassword(props: {
  invitationId: string
  kind: Kind
  invitation: Extract<Shown, { kind: 'NEW' }>
  onCreated: () => void
}) {
  const { invitationId } = props
  const queryClient = useQueryClient()
  const router = useRouter()
  const ofCompany = useMutation(createReceivedPassword)
  const ofApp = useMutation(createReceivedAppPassword)
  const send = props.kind === 'APP' ? ofApp : ofCompany
  const [visible, setVisible] = useState(false)
  const form = useSchemaForm(PasswordForm, { name: '', password: '', confirm: '' }, 'onBlur')
  async function submit(values: z.output<typeof PasswordForm>) {
    try {
      await send.mutateAsync({
        params: { invitationId },
        body: { name: values.name, password: values.password, revision: props.invitation.revision },
      })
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
        label="Nome"
        type="text"
        autoComplete="name"
        invalid="Escreva o seu nome."
      />
      <TextField
        name="password"
        label="Senha"
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        invalid="Use de 8 a 128 caracteres."
      />
      <p className="text-text-2">8 caracteres ou mais</p>
      <Button type="button" aria-pressed={visible} onClick={() => setVisible((value) => !value)}>
        {visible ? 'Ocultar senha' : 'Mostrar senha'}
      </Button>
      <TextField
        name="confirm"
        label="Confirmar senha"
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        invalid="As senhas não são iguais."
      />
      <FormAlert />
      <SubmitButton idle="Criar senha" pending="Criando…" />
    </Form>
  )
}

function InvitationActions(props: {
  invitationId: string
  kind: Kind
  invitation: OpenInvitation
}) {
  const { invitationId, invitation } = props
  const router = useRouter()
  const acceptCompany = useMutation({
    ...acceptReceivedInvitation,
    onSuccess: ({ company }) =>
      router.navigate({ to: '/companies/$companyId', params: { companyId: company.id } }),
  })
  const acceptApp = useMutation({
    ...acceptReceivedAppInvitation,
    onSuccess: ({ app }) => openApp(app),
  })
  const declineCompany = useMutation({
    ...declineReceivedInvitation,
    onSuccess: () => router.invalidate({ sync: true }),
  })
  const declineApp = useMutation({
    ...declineReceivedAppInvitation,
    onSuccess: () => router.invalidate({ sync: true }),
  })
  const accept = props.kind === 'APP' ? acceptApp : acceptCompany
  const decline = props.kind === 'APP' ? declineApp : declineCompany
  const form = useForm()
  async function submit(kind: 'ACCEPT' | 'DECLINE') {
    try {
      const input = { params: { invitationId }, body: { revision: invitation.revision } }
      if (kind === 'ACCEPT') await accept.mutateAsync(input)
      else await decline.mutateAsync(input)
    } catch (error) {
      setServerError(form, error)
    }
  }
  const pending = accept.isPending || decline.isPending
  return (
    <Form form={form} onSubmit={() => submit('ACCEPT')}>
      <FormAlert />
      <div className="flex flex-wrap gap-md">
        {invitation.kind === 'INVITED' && (
          <Button type="submit" variant="primary" disabled={pending}>
            {accept.isPending ? 'Aceitando…' : 'Aceitar convite'}
          </Button>
        )}
        <Button type="button" disabled={pending} onClick={() => void submit('DECLINE')}>
          {decline.isPending ? 'Recusando…' : 'Recusar convite'}
        </Button>
      </div>
    </Form>
  )
}

function OtherSession({ signedInAs }: { signedInAs: string }) {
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
      <PageTitle>Este convite foi enviado para outro e-mail.</PageTitle>
      <p className="text-text">Você entrou como {signedInAs}.</p>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
      <Button disabled={send.isPending} onClick={() => send.mutate(undefined)}>
        {send.isPending ? 'Saindo…' : 'Sair e abrir o convite'}
      </Button>
    </>
  )
}

const CLOSED = {
  EXPIRED: 'Este convite venceu.',
  ACCEPTED: 'Este convite já foi usado.',
  DECLINED: 'Este convite foi recusado.',
  CANCELED: 'Este convite foi cancelado.',
}

/** What a link whose reader already has it shows: the company's, or the app's. */
function Joined(props: {
  invitation: Extract<InvitationView | AppInvitationView, { kind: 'JOINED' }>
}) {
  const { invitation } = props
  if ('app' in invitation) {
    return (
      <>
        <PageTitle>{`Você já usa o app ${invitation.app.projectName}.`}</PageTitle>
        <a href={`https://${invitation.app.address}/`} className={buttonVariants()}>
          Abrir app
        </a>
      </>
    )
  }
  return (
    <>
      <PageTitle>{`Você já faz parte de ${invitation.company.name}.`}</PageTitle>
      <Link
        to="/companies/$companyId"
        params={{ companyId: invitation.company.id }}
        className={buttonVariants()}
      >
        Abrir empresa
      </Link>
    </>
  )
}

function Entry(props: {
  invitationId: string
  kind: Kind
  invitation: InvitationView | AppInvitationView
}) {
  const { invitationId, kind, invitation } = props
  const [createdFor, setCreatedFor] = useState<string>()
  const created =
    createdFor === invitationId && (invitation.kind === 'NEW' || invitation.kind === 'INVITED')
  const entry = kind === 'APP' ? `/app-invitations/${invitationId}` : `/invitations/${invitationId}`
  let content: ReactNode
  switch (invitation.kind) {
    case 'CLOSED':
      content = <PageTitle>{CLOSED[invitation.state]}</PageTitle>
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
          <PageTitle>{invitationTitle(invitation)}</PageTitle>
          <p className="text-text-2">
            Válido até{' '}
            {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
              new Date(invitation.expiresAt),
            )}
            .
          </p>
          {invitation.kind === 'NEW' && (
            <InvitationPassword
              invitationId={invitationId}
              kind={kind}
              invitation={invitation}
              onCreated={() => setCreatedFor(invitationId)}
            />
          )}
          {invitation.kind === 'HAS_PASSWORD' && (
            <Link
              to="/login"
              search={{ redirect: entry }}
              className={buttonVariants({ variant: 'primary' })}
            >
              Entrar
            </Link>
          )}
          <InvitationActions invitationId={invitationId} kind={kind} invitation={invitation} />
        </>
      )
      break
    default:
      content = invitation satisfies never
  }
  return (
    <section className="flex w-full flex-col items-start gap-lg">
      {created && <Notice>Senha criada. Você já entrou.</Notice>}
      {created && invitation.kind === 'NEW' ? null : content}
    </section>
  )
}

export function InvitationEntry() {
  const { invitationId } = entryRoute.useParams()
  const { invitation } = entryRoute.useLoaderData()
  return <Entry invitationId={invitationId} kind="COMPANY" invitation={invitation} />
}

export function AppInvitationEntry() {
  const { invitationId } = appEntryRoute.useParams()
  const { invitation } = appEntryRoute.useLoaderData()
  return <Entry invitationId={invitationId} kind="APP" invitation={invitation} />
}

export function InvitationNotFound() {
  return <NotFound hint="Confira o endereço do convite." />
}
