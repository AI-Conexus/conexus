import { createFileRoute } from '@tanstack/react-router'
import { WelcomeCompany } from '../../../../../hub/identity/components/welcome-company.tsx'

export const Route = createFileRoute('/_app/companies/$companyId_/welcome/company')({
  staticData: { place: 'Sua empresa', step: 1 },
  component: WelcomeCompany,
})
