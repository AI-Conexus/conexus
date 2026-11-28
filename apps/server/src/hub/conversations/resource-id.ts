import { CompanyId, PersonId, ProjectId } from '@conexus/hub-api'
import { z } from 'zod'
import { Failure } from '../../platform/failure.ts'

export const ResourceId = z.string().brand('ResourceId')
export type ResourceId = z.infer<typeof ResourceId>

/**
 * The key a conversation's Mastra memory is kept under: the person's, inside their company and, when
 * the conversation belongs to one, their Projeto. Only the server builds it (`ownerOf` reads it back).
 */
type ConversationOwner = {
  companyId: CompanyId
  projectId: ProjectId | null
  personId: PersonId
}

export function resourceIdOf(owner: ConversationOwner): ResourceId {
  const company = `company:${owner.companyId}`
  const person = `person:${owner.personId}`
  return ResourceId.parse(
    owner.projectId === null
      ? `${company}:${person}`
      : `${company}:project:${owner.projectId}:${person}`,
  )
}

const RESOURCE = /^company:([^:]+)(?::project:([^:]+))?:person:([^:]+)$/

/**
 * The inverse of `resourceIdOf`. A resource id is born on the server, so one that does not match is a
 * defect of the Hub, never a client's input.
 */
export function ownerOf(resourceId: string): ConversationOwner {
  const [, company, project, person] = RESOURCE.exec(resourceId) ?? []
  const owner = z
    .object({
      companyId: CompanyId,
      projectId: ProjectId.nullable(),
      personId: PersonId,
    })
    .safeParse({ companyId: company, projectId: project ?? null, personId: person })
  if (!owner.success) throw new Failure('INTERNAL_UNEXPECTED', { cause: owner.error })
  return owner.data
}
