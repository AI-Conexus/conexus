import { z } from 'zod'
import type { FailureCode } from '../core/failures.ts'
import { defineOperation } from '../core/operation.ts'
import { CompanyId } from '../identity/companies.ts'
import { PersonId } from '../identity/identity.ts'
import { QUERY_SQL_MAX } from './company-data.ts'

export const SavedQueryId = z.uuid().brand<'SavedQueryId'>()
export type SavedQueryId = z.infer<typeof SavedQueryId>

export const SAVED_QUERY_NAME_MAX = 80

export const SavedQuery = z.object({
  id: SavedQueryId,
  name: z.string(),
  sql: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  /** Who saved it, by `personNameColumn`; the row leaves with its member (cascade), so a listed owner is a member. */
  owner: z.object({ id: PersonId, name: z.string() }),
  mine: z.boolean(),
  /** Da empresa: the company's members who read at least one lake table list it; else only its owner. */
  shared: z.boolean(),
})
export type SavedQuery = z.infer<typeof SavedQuery>

export const NewSavedQuery = z.object({
  name: z.string().trim().min(1).max(SAVED_QUERY_NAME_MAX),
  sql: z.string().trim().min(1).max(QUERY_SQL_MAX),
  shared: z.boolean(),
})
export type NewSavedQuery = z.infer<typeof NewSavedQuery>

const InCompany = z.object({ companyId: CompanyId })
const FAILURES = [
  'NOT_FOUND',
  'SESSION_REQUIRED',
  'DATABASE_UNAVAILABLE',
] as const satisfies readonly FailureCode[]

export const listSavedQueries = defineOperation({
  id: 'listSavedQueries',
  access: 'readSavedQueries',
  summary:
    'Lists the asking member’s saved queries and the company’s shared ones of others when they read the lake, newest first.',
  method: 'GET',
  path: '/api/companies/{companyId}/data/saved-queries',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: z.object({ queries: z.array(SavedQuery) }) },
  failures: FAILURES,
})

export const saveQuery = defineOperation({
  id: 'saveQuery',
  access: 'keepSavedQueries',
  summary:
    'Keeps a query with a name for the asking member, for them alone or shared with the company.',
  method: 'POST',
  path: '/api/companies/{companyId}/data/saved-queries',
  write: {
    kind: 'command',
    again: 'Two clicks save two queries; the attempt key of C37 is not part of this card.',
  },
  // The SQL at its longest, six bytes a character in JSON, and room for the name.
  bodyLimit: (QUERY_SQL_MAX + 1_000) * 6,
  input: { params: InCompany, body: NewSavedQuery },
  success: { status: 201, body: SavedQuery },
  failures: FAILURES,
})

export const deleteSavedQuery = defineOperation({
  id: 'deleteSavedQuery',
  access: 'keepSavedQueries',
  summary: 'Deletes one of the asking member’s saved queries.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/data/saved-queries/{savedQueryId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: InCompany.extend({ savedQueryId: SavedQueryId }) },
  success: { status: 204 },
  failures: FAILURES,
})
