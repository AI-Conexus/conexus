import { createFileRoute } from '@tanstack/react-router'
import { WelcomeCompany } from '../../../../../hub/identity/components/welcome-company.tsx'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/welcome/company')({
  staticData: { place: i18n.t('identity:welcomeCompany.title'), step: 1 },
  component: WelcomeCompany,
})
