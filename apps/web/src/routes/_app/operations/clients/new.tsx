import { createFileRoute } from '@tanstack/react-router'
import { RegisterCompanyForm } from '../../../../features/operations/components/register-company-form.tsx'
import { i18n } from '../../../../lib/i18n.ts'

export const Route = createFileRoute('/_app/operations/clients/new')({
  staticData: { place: i18n.t('operations:list.register') },
  component: RegisterCompanyForm,
})
