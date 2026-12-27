import { createFileRoute } from '@tanstack/react-router'
import { RegisterClientForm } from '../../../../features/operations/components/register-client-form.tsx'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/operations/clients/new')({
  staticData: { place: i18n.t('operations:list.register') },
  component: RegisterClientForm,
})
