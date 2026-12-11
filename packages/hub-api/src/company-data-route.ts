import { z } from 'zod'
import { CompanyId } from './companies.ts'
import { Described, LakeReadRequest, ReadAnswer } from './company-data.ts'
import { defineOperation } from './operation.ts'

const InCompany = z.object({ companyId: CompanyId })

// The SQL at its longest, six bytes a character in JSON, and room for the other fields.
const READ_BODY = 4_000 * 6 + 1_000

export const readCompanyData = defineOperation({
  id: 'readCompanyData',
  summary:
    "Reads the company's lake as the person asks: one table of the catalog, or a query. A table outside the person's access returns no row and no column.",
  method: 'POST',
  path: '/api/companies/{companyId}/data/read',
  bodyLimit: READ_BODY,
  input: { params: InCompany, body: LakeReadRequest },
  success: { status: 200, body: ReadAnswer },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'LAKE_READS_EXCEEDED', 'DATABASE_UNAVAILABLE'],
})

export const describeCompanyData = defineOperation({
  id: 'describeCompanyData',
  summary:
    'Answers the catalog of the company data the asking member reads: the systems and the lake tables.',
  method: 'GET',
  path: '/api/companies/{companyId}/data/catalog',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: Described },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
