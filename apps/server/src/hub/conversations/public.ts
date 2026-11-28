import type { CompanyId, ConversationId, PersonId, ProjectId } from '@conexus/hub-api'

export type { Conversations } from './conversations.ts'
export { createConversations } from './conversations.ts'
export { resourceIdOf } from './resource-id.ts'

export type ConversationAgent = 'builder'

export type OwnedConversation = Readonly<{
  id: ConversationId
  companyId: CompanyId
  projectId: ProjectId | null
  personId: PersonId
  agent: ConversationAgent
  createdAt: Date
}>

/** What leaving a conversation asks of Mastra (code C4). The `resourceId` is `resourceIdOf`'s. */
export type ConversationThreads = {
  forget(conversation: {
    id: ConversationId
    agent: ConversationAgent
    resourceId: string
  }): Promise<void>
}

/** A company, and perhaps a Projeto or a person of it: the scope of the lake clock's release too. */
export type ConversationReleaseScope = {
  companyId: CompanyId
  projectId?: ProjectId
  personId?: PersonId
}
