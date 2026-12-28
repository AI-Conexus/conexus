import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import { CompanyId, CompanyName } from '../identity/companies.ts'

const At = z.iso.datetime({ offset: true })

/**
 * A company's data lake as the Central shows it: the Hub's row, settled against the stack when it
 * was moving (decision A of the company lake lifecycle card).
 */
export const CompanyLake = z.discriminatedUnion('state', [
  z.object({ state: z.literal('NONE') }),
  z.object({ state: z.literal('CREATING'), since: At }),
  z.object({
    state: z.literal('READY'),
    bucket: z.string(),
    region: z.string(),
    readyAt: At,
    /** The lake was made by a recipe without the treatment's areas, `silver` and `gold`. */
    outdated: z.boolean(),
  }),
  z.object({ state: z.literal('FAILED'), code: z.literal('LAKE_CREATE_FAILED'), at: At }),
  z.object({ state: z.literal('DELETING'), since: At }),
  z.object({ state: z.literal('DELETE_FAILED'), at: At }),
])
export type CompanyLake = z.infer<typeof CompanyLake>

const OfCompany = z.object({ companyId: CompanyId })
const Answer = z.object({ lake: CompanyLake })

export const getClientLake = defineOperation({
  id: 'getClientLake',
  summary: "Reads a client's data lake, for the operator; a moving one is read from its stack.",
  method: 'GET',
  path: '/api/clients/{companyId}/lake',
  bodyLimit: 1024,
  input: { params: OfCompany },
  success: { status: 200, body: Answer },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const createClientLake = defineOperation({
  id: 'createClientLake',
  summary:
    "Starts creating a client's data lake, for the operator; a second click answers the same.",
  method: 'POST',
  path: '/api/clients/{companyId}/lake',
  write: { kind: 'command', outside: 'The lake is written as creating before AWS is asked.' },
  bodyLimit: 1024,
  input: { params: OfCompany },
  success: { status: 202, body: Answer },
  failures: ['NOT_FOUND', 'LAKE_BUSY', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const deleteClientLake = defineOperation({
  id: 'deleteClientLake',
  summary: "Starts deleting a client's data lake, at once and for good, by the company's name.",
  method: 'DELETE',
  path: '/api/clients/{companyId}/lake',
  write: { kind: 'command', outside: 'The lake is written as deleting before AWS is asked.' },
  bodyLimit: 1024,
  input: { params: OfCompany, body: z.object({ name: CompanyName }) },
  success: { status: 202, body: Answer },
  failures: [
    'NOT_FOUND',
    'CLIENT_NAME_MISMATCH',
    'LAKE_BUSY',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})
