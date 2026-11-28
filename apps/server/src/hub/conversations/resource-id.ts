import type { CompanyId, PersonId, ProjectId } from '@conexus/hub-api'
import { z } from 'zod'

export const ResourceId = z.string().brand('ResourceId')
export type ResourceId = z.infer<typeof ResourceId>

/**
 * The key a conversation's Mastra memory is kept under: the person's, inside their company and, when
 * the conversation belongs to one, their Projeto. Only the server builds it, and nothing reads one
 * back.
 */
export function resourceIdOf(owner: {
  companyId: CompanyId
  projectId: ProjectId | null
  personId: PersonId
}): ResourceId {
  const company = `company:${owner.companyId}`
  const person = `person:${owner.personId}`
  return ResourceId.parse(
    owner.projectId === null
      ? `${company}:${person}`
      : `${company}:project:${owner.projectId}:${person}`,
  )
}
