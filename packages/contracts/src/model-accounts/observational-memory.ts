import { z } from 'zod'
import { ModelId } from '../conversations/conversations.ts'
import type { FailureCode } from '../core/failures.ts'
import { defineOperation } from '../core/operation.ts'
import { CompanyId } from '../identity/companies.ts'

/**
 * One role's choice: `null` follows the conversation's model, `'auto'` is the company's cheapest
 * model (Mastra's `'auto'` for observational memory), and a model id is that model. A company that
 * never chose reads `'auto'`.
 */
const ObservationalMemoryChoice = z.union([z.literal('auto'), ModelId]).nullable()

export const ObservationalMemoryModels = z.object({
  observer: ObservationalMemoryChoice,
  reflector: ObservationalMemoryChoice,
})
export type ObservationalMemoryModels = z.infer<typeof ObservationalMemoryModels>

export const ObservationalMemoryRole = z.enum(['observer', 'reflector'])
export type ObservationalMemoryRole = z.infer<typeof ObservationalMemoryRole>

const InCompany = z.object({ companyId: CompanyId })
const READ_FAILURES = [
  'NOT_FOUND',
  'SESSION_REQUIRED',
  'DATABASE_UNAVAILABLE',
] as const satisfies readonly FailureCode[]

export const readObservationalMemoryModels = defineOperation({
  id: 'readObservationalMemoryModels',
  summary: 'Reads the company’s Observer and Reflector model selections.',
  method: 'GET',
  path: '/api/companies/{companyId}/observational-memory-models',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: ObservationalMemoryModels },
  failures: READ_FAILURES,
})

export const setObservationalMemoryModel = defineOperation({
  id: 'setObservationalMemoryModel',
  summary: 'Sets or resets one of the company’s observational-memory models.',
  method: 'PUT',
  path: '/api/companies/{companyId}/observational-memory-models',
  write: {
    kind: 'last-writer-wins',
    reason: 'One visible choice per role; nothing typed is lost.',
  },
  bodyLimit: 1024,
  input: {
    params: InCompany,
    body: z.object({ role: ObservationalMemoryRole, model: ObservationalMemoryChoice }),
  },
  success: { status: 200, body: ObservationalMemoryModels },
  failures: [...READ_FAILURES, 'MODEL_UNKNOWN', 'MODEL_NO_ACCOUNT'],
})
