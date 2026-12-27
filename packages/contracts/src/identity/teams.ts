import { z } from 'zod'
import { LIBRARY_ID } from '../core/library-ids.ts'
import { defineOperation } from '../core/operation.ts'
import { CompanyId } from './companies.ts'
import { PersonId } from './identity.ts'

/** A company's group of people, which the library calls a team. */
export const TeamId = z.string().regex(LIBRARY_ID).brand('TeamId')
export type TeamId = z.infer<typeof TeamId>

export const TeamView = z.object({
  id: TeamId,
  name: z.string(),
  members: z.array(z.object({ personId: PersonId, name: z.string() })),
})
export type TeamView = z.infer<typeof TeamView>

export const listTeams = defineOperation({
  id: 'listTeams',
  summary: 'Lists the company’s groups and who is in each, for every member.',
  method: 'GET',
  path: '/api/companies/{companyId}/teams',
  bodyLimit: 1024,
  input: { params: z.object({ companyId: CompanyId }) },
  success: { status: 200, body: z.object({ teams: z.array(TeamView) }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
