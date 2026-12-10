import type { AppEntry, AppInvitationView, InvitationView } from '@conexus/hub-api'
import { createInvitationPassword, ROLE_LABELS } from '@conexus/hub-api'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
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
import { NotFound } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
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
  const as = invitation.role === null ? '' : ` como ${ROLE_LABELS[invitation.role]}`
  return `${inviterName} convidou você para ${company.name}${as}.`
}

/** The app is another address, so the browser leaves the Hub for it (step 18). */
function openApp(app: AppEntry) {
  globalThis.location.assign(`https://${app.address}/`)
}

function InvitationPassword(props: {
  invitation: Extract<Shown, { kind: 'NEW' }>
  onCreated: () => void
}) {
  const { invitationId } = entryRoute.useParams()
  const queryClient = useQueryClient()
  const router = useRouter()
  const viaHub = useMutation(createReceivedPassword)
  const viaLibrary = useMutation(createCompanyPassword)
  const [visible, setVisible] = useState(false)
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

function InvitationActions({ invitation }: { invitation: OpenInvitation }) {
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
    try {
      if ('revision' in invitation) {
        const input = { params: { invitationId }, body: { revision: invitation.revision } }
        if (kind === 'ACCEPT') await accept.mutateAsync(input)
        else await decline.mutateAsync(input)
      } else if (kind === 'ACCEPT') await acceptOwn.mutateAsync({ invitationId })
      else await declineOwn.mutateAsync({ invitationId })
    } catch (error) {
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
            {accept.isPending || acceptOwn.isPending ? 'Aceitando…' : 'Aceitar convite'}
          </Button>
        )}
        <Button type="button" disabled={pending} onClick={() => void submit('DECLINE')}>
          {decline.isPending || declineOwn.isPending ? 'Recusando…' : 'Recusar convite'}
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
      <PageHeader title="Este convite foi enviado para outro e-mail." />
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
        <PageHeader title={`Você já usa o app ${invitation.app.projectName}.`} />
        <a href={`https://${invitation.app.address}/`} className={buttonVariants()}>
          Abrir app
        </a>
      </>
    )
  }
  return (
    <>
      <PageHeader title={`Você já faz parte de ${invitation.company.name}.`} />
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

export function InvitationEntry() {
  const { invitationId } = entryRoute.useParams()
  const { invitation } = entryRoute.useLoaderData()
  const [createdFor, setCreatedFor] = useState<string>()
  const created =
    createdFor === invitationId && (invitation.kind === 'NEW' || invitation.kind === 'INVITED')
  let content: ReactNode
  switch (invitation.kind) {
    case 'CLOSED':
      content = <PageHeader title={CLOSED[invitation.state]} />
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
          <p className="text-text-2">Válido até {dayAndHour(invitation.expiresAt)}.</p>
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
              Entrar
            </Link>
          )}
          <InvitationActions invitation={invitation} />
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

export function InvitationNotFound() {
  return <NotFound hint="Confira o endereço do convite." />
}
