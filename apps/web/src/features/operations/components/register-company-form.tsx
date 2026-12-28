import { registerClient } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { useAttemptKey } from '../../../lib/attempt-key.ts'
import { unconfirmedText } from '../../../lib/hub.ts'
import { i18n } from '../../../lib/i18n.ts'
import { sendRegistration } from '../api/queries.ts'
import { CompanyFields, fieldOf, undecided } from './company-fields.tsx'

const UNCONFIRMED = unconfirmedText(
  i18n.t('operations:unconfirmed.registration'),
  i18n.t('operations:unconfirmed.seeListFirst'),
)
// Set while a registration has no whole answer, in the tab's own storage, so a reload that loses the
// attempt key shows the current list and asks instead of a blank form (the founder's answer J).
const IN_FLIGHT = 'conexus-registration-in-flight'

function inFlight(set?: boolean): boolean {
  try {
    if (set === true) sessionStorage.setItem(IN_FLIGHT, '1')
    if (set === false) sessionStorage.removeItem(IN_FLIGHT)
    return sessionStorage.getItem(IN_FLIGHT) !== null
  } catch {
    // biome-ignore lint/plugin: storage the browser refuses reads as no attempt in flight (C53)
    return false
  }
}

/**
 * "Cadastrar cliente": the company is born with no member, and its administrator gets step 4.1's
 * invitation as its first owner. An answer that did not settle keeps the values and the key.
 */
export function RegisterCompanyForm() {
  const { t } = useTranslation('operations')
  const router = useRouter()
  const send = useMutation({
    ...sendRegistration,
    // A bounced address still registered the company: it opens, saying the invitation did not arrive.
    onSuccess: ({ client: company, mailBounced }) =>
      router.navigate({
        to: '/operations/clients/$companyId',
        params: { companyId: company.companyId },
        search:
          mailBounced && company.state.kind === 'AWAITING_OWNER'
            ? { convite: company.state.ownerInvitation.id }
            : {},
      }),
  })
  const attempt = useAttemptKey()
  useEffect(() => {
    if (inFlight()) {
      inFlight(false)
      void router.navigate({ to: '/operations/clients', search: { notice: 'unconfirmed' } })
    }
    // Leaving the form inside the app clears the mark; only a reload, which runs no cleanup, keeps it.
    return () => void inFlight(false)
  }, [router])
  const form = useSchemaForm(registerClient.input.body, {
    cnpj: '',
    legalName: '',
    name: '',
    ownerEmail: '',
  })

  async function submit(body: z.output<typeof registerClient.input.body>) {
    try {
      inFlight(true)
      await attempt((attemptKey) => send.mutateAsync({ body, attemptKey }))
      inFlight(false)
    } catch (error) {
      if (undecided(error)) form.setError('root.server', { type: 'server', message: UNCONFIRMED })
      else {
        inFlight(false)
        setServerError(form, error, fieldOf(error))
      }
    }
  }

  return (
    <section className="flex w-full max-w-column flex-col gap-lg">
      <PageHeader title={t('list.register')} />
      <Form form={form} onSubmit={submit}>
        <CompanyFields />
        <TextField
          name="ownerEmail"
          label={t('administratorEmail')}
          type="email"
          autoComplete="off"
          invalid={t('emailMissing')}
        />
        <p className="text-label text-text-2">{t('register.hint')}</p>
        <FormAlert />
        <SubmitButton idle={t('list.register')} pending={t('register.registering')} />
      </Form>
    </section>
  )
}
