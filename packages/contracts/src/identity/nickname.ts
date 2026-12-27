import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import { CompanyNickname } from './address.ts'
import { CompanyDetail, CompanyRead, InCompany } from './companies.ts'

export const setCompanyNickname = defineOperation({
  id: 'setCompanyNickname',
  summary: 'Sets, once, the nickname the company’s apps’ addresses carry; only its owner sets it.',
  method: 'PUT',
  path: '/api/companies/{companyId}/nickname',
  write: { kind: 'command', reason: 'Written once; another value is refused.' },
  bodyLimit: 1024,
  input: { params: InCompany, body: z.object({ nickname: CompanyNickname }) },
  success: { status: 200, body: z.object({ company: CompanyDetail }) },
  failures: [
    'NOT_FOUND',
    'COMPANY_NICKNAME_TAKEN',
    'COMPANY_NICKNAME_RESERVED',
    'COMPANY_NICKNAME_SET',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const getCompanyByNickname = defineOperation({
  id: 'getCompanyByNickname',
  summary: 'Reads a company the person belongs to by its nickname, as the read by id answers it.',
  method: 'GET',
  path: '/api/companies/by-nickname/{nickname}',
  bodyLimit: 1024,
  input: { params: z.object({ nickname: CompanyNickname }) },
  success: { status: 200, body: CompanyRead },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
