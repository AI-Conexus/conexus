import { createFileRoute } from '@tanstack/react-router'
import { companyIdParams, leaveCompanyId } from '../../../features/identity/utils/enter-company.ts'

// A company by its id: the addresses before #2136 and the links to another company. It has no
// page; it takes the address to the company's own, under its nickname.
export const Route = createFileRoute('/_app/companies/$companyId')({
  params: companyIdParams,
  beforeLoad: ({ context, params, location }) =>
    leaveCompanyId({ context, companyId: params.companyId, location }),
})
