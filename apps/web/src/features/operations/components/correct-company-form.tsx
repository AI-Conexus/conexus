import type { CompanyRecord } from '@conexus/contracts'
import { correctClient } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  useSchemaForm,
} from '../../../components/form.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sendCorrection } from '../api/queries.ts'
import { maskedCnpj } from '../utils/cnpj.ts'
import { CompanyFields, fieldOf } from './company-fields.tsx'

type Correction = z.output<typeof correctClient.input.body>

/** "Corrigir dados": the current values, sent back with the revision they were read at (code C38). */
export function CorrectCompanyForm({
  company,
  onDone,
}: {
  company: CompanyRecord
  onDone: () => void
}) {
  const { t } = useTranslation('operations')
  const send = useMutation({ ...sendCorrection, onSuccess: onDone })
  const form = useSchemaForm(correctClient.input.body, {
    cnpj: maskedCnpj(company.cnpj),
    legalName: company.legalName,
    name: company.name,
    revision: company.revision,
  })

  async function submit(body: Correction) {
    try {
      await send.mutateAsync({ params: { companyId: company.companyId }, body })
    } catch (error) {
      const field = fieldOf(error)
      setServerError(form, error, field === 'ownerEmail' ? undefined : field)
    }
  }

  return (
    <section className="flex w-full max-w-column flex-col gap-lg">
      <SectionTitle>{t('correctData')}</SectionTitle>
      <Form form={form} onSubmit={submit}>
        <CompanyFields />
        <FormAlert />
        <SubmitButton idle={t('save')} pending={t('saving')} />
        <Button type="button" disabled={send.isPending} onClick={onDone}>
          {t('back')}
        </Button>
      </Form>
    </section>
  )
}
