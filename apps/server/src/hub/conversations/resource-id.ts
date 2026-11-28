import type { OwnedConversation } from './public.ts'

/**
 * The key a conversation's Mastra memory is kept under: the person's, inside their company and, when
 * the conversation belongs to one, their Projeto. Only the server builds it, and nothing reads one
 * back.
 */
export function resourceIdOf(
  owner: Pick<OwnedConversation, 'companyId' | 'projectId' | 'personId'>,
): string {
  const of = `company:${owner.companyId}`
  const person = `person:${owner.personId}`
  return owner.projectId === null ? `${of}:${person}` : `${of}:project:${owner.projectId}:${person}`
}
