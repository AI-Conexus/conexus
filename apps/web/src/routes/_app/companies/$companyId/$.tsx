import { createFileRoute } from '@tanstack/react-router'

// Every address below a company by its id, which its parent takes to the nickname's.
export const Route = createFileRoute('/_app/companies/$companyId/$')({})
