import { defineOperation } from '../core/operation.ts'
import { ConnectionSlug } from '../identity/address.ts'
import { InCompany } from '../identity/companies.ts'
import { ConnectionDetail, READ_FAILURES } from './connectors.ts'

export const getConnectionBySlug = defineOperation({
  id: 'getConnectionBySlug',
  summary:
    'Reads one connection by its name in the company’s addresses, as the read by id answers it.',
  method: 'GET',
  path: '/api/companies/{companyId}/connections/by-slug/{slug}',
  bodyLimit: 1024,
  input: { params: InCompany.extend({ slug: ConnectionSlug }) },
  success: { status: 200, body: ConnectionDetail },
  failures: [...READ_FAILURES, 'CONNECTION_NOT_FOUND'],
})
