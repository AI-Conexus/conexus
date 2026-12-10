import { Email } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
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
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { HubFailure } from '../../../platform/hub.ts'
import { requestRecovery } from '../api/queries.ts'

const RECOVERY = z.object({ email: Email })
const SENT = 'Se houver uma conta com esse e-mail, enviamos um link. Ele vale por 1 hora.'

function BackToSignIn() {
  return (
    <Link to="/login" className={buttonVariants({ variant: 'ghost' })}>
      Voltar para entrar
    </Link>
  )
}

/**
 * The answer is the same whether or not an account exists, so anything but the limit on requests
 * (the one failure with a sentence and no library code) reads as sent: a cut or a 502 or 503 would otherwise tell the two apart.
 */
export function ForgotPasswordForm() {
  const send = useMutation(requestRecovery)
  const form = useSchemaForm(RECOVERY, { email: '' })
  const [sent, setSent] = useState(false)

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
        <PageHeader title="Veja o seu e-mail" />
        <Notice>{SENT}</Notice>
        <BackToSignIn />
      </section>
    )
  }
  return (
    <section className="flex w-full flex-col gap-lg">
      <PageHeader
        title="Esqueci minha senha"
        description={
          <p className="text-text-2">Escreva o e-mail da sua conta para receber um link.</p>
        }
      />
      <Form form={form} onSubmit={submit}>
        <TextField
          name="email"
          label="E-mail"
          type="email"
          autoComplete="username"
          invalid="Escreva um e-mail."
        />
        <FormAlert />
        <SubmitButton idle="Enviar o link" pending="Enviando…" />
      </Form>
      <BackToSignIn />
    </section>
  )
}
