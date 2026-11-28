import { randomUUID } from 'node:crypto'
import type { Person } from '@conexus/hub-api'
import { CompanyId, ConversationId, PersonId, ProjectId } from '@conexus/hub-api'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, Database, Scope } from '../../platform/database.ts'
import { transactionLock } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { liveProjectOf } from '../projects/public.ts'
import type {
  ConversationAgent,
  ConversationReleaseScope,
  ConversationThreads,
  OwnedConversation,
} from './public.ts'
import { resourceIdOf } from './resource-id.ts'
import { conversation } from './tables.ts'

const Agent = z.enum(['builder'])

type Deps = {
  database: Database
  identity: Pick<IdentityPorts, 'admitMember'>
  threads: ConversationThreads
}

type Opening = {
  companyId: CompanyId
  projectId: ProjectId | undefined
  agent: ConversationAgent
  attemptKey: string
}

const COLUMNS = {
  id: conversation.id,
  companyId: conversation.companyId,
  projectId: conversation.projectId,
  personId: conversation.personId,
  agent: conversation.agent,
  createdAt: conversation.createdAt,
}

type Row = {
  id: string
  companyId: string
  projectId: string | null
  personId: string
  agent: string
  createdAt: Date
}

function ownedOf(row: Row): OwnedConversation {
  return {
    id: ConversationId.parse(row.id),
    companyId: CompanyId.parse(row.companyId),
    projectId: row.projectId === null ? null : ProjectId.parse(row.projectId),
    personId: PersonId.parse(row.personId),
    agent: Agent.parse(row.agent),
    createdAt: row.createdAt,
  }
}

function scopeOf(person: Person, companyId: CompanyId): Scope {
  return { kind: 'COMPANY', companyId, personId: person.id }
}

async function replayOf(tx: CommandTx, person: Person, input: Opening) {
  const [row] = await tx
    .select(COLUMNS)
    .from(conversation)
    .where(
      and(
        eq(conversation.companyId, input.companyId),
        eq(conversation.personId, person.id),
        eq(conversation.attemptKey, input.attemptKey),
      ),
    )
  if (row === undefined) return undefined
  if (row.projectId !== (input.projectId ?? null) || row.agent !== input.agent)
    throw new Failure('IDEMPOTENCY_CONFLICT')
  return row
}

async function open(deps: Deps, person: Person, input: Opening) {
  const { companyId, projectId } = input
  return deps.database.command(scopeOf(person, companyId), async (tx) => {
    await deps.identity.admitMember({
      tx,
      personId: person.id,
      companyId,
      action: 'useConversations',
    })
    if (projectId === undefined || (await liveProjectOf(tx, { companyId, projectId })) === undefined)
      throw new Failure('NOT_FOUND', { details: { reason: 'NO_PROJECT' } })
    await transactionLock(tx, `conexus.conversation:${companyId}:${person.id}:${input.attemptKey}`)
    const replay = await replayOf(tx, person, input)
    if (replay !== undefined) return { conversation: ownedOf(replay), created: false }
    const [row] = await tx
      .insert(conversation)
      .values({
        id: randomUUID(),
        companyId,
        projectId,
        personId: person.id,
        agent: input.agent,
        attemptKey: input.attemptKey,
        createdAt: sql`statement_timestamp()`,
      })
      .returning(COLUMNS)
    if (row === undefined) throw new Failure('INTERNAL_UNEXPECTED')
    return { conversation: ownedOf(row), created: true }
  })
}

async function find(
  deps: Deps,
  person: Person,
  input: { companyId: CompanyId; conversationId: ConversationId },
) {
  const [row] = await deps.database.read(scopeOf(person, input.companyId), (tx) =>
    tx
      .select(COLUMNS)
      .from(conversation)
      .where(
        and(
          eq(conversation.id, input.conversationId),
          eq(conversation.companyId, input.companyId),
        ),
      ),
  )
  return row === undefined ? undefined : ownedOf(row)
}

async function list(
  deps: Deps,
  person: Person,
  input: { companyId: CompanyId; projectId: ProjectId | undefined; agent: ConversationAgent },
) {
  const rows = await deps.database.read(scopeOf(person, input.companyId), (tx) =>
    tx
      .select(COLUMNS)
      .from(conversation)
      .where(
        and(
          eq(conversation.companyId, input.companyId),
          eq(conversation.visibility, 'private'),
          eq(conversation.agent, input.agent),
          input.projectId === undefined
            ? isNull(conversation.projectId)
            : eq(conversation.projectId, input.projectId),
        ),
      )
      .orderBy(desc(conversation.createdAt), desc(conversation.id)),
  )
  return rows.map(ownedOf)
}

/**
 * The thread goes before its row, which is the index that finds it (data D17): a failure leaves the
 * row for the next attempt, and a thread already gone does not fail the repeat. No transaction is
 * open while Mastra is called (data D22).
 */
async function release(deps: Deps, scope: ConversationReleaseScope) {
  const company: Scope = { kind: 'COMPANY', companyId: scope.companyId, personId: null }
  const rows = await deps.database.read(company, (tx) =>
    tx
      .select(COLUMNS)
      .from(conversation)
      .where(
        and(
          eq(conversation.companyId, scope.companyId),
          scope.projectId === undefined ? undefined : eq(conversation.projectId, scope.projectId),
          scope.personId === undefined ? undefined : eq(conversation.personId, scope.personId),
        ),
      )
      .orderBy(conversation.createdAt, conversation.id),
  )
  for (const row of rows.map(ownedOf)) {
    await deps.threads.forget({ id: row.id, agent: row.agent, resourceId: resourceIdOf(row) })
    await deps.database.command(company, (tx) =>
      tx.delete(conversation).where(eq(conversation.id, row.id)),
    )
  }
}

/**
 * The owners of the harness conversations (the Builder's, later the Assistant's). Mastra keeps the
 * conversation; the Hub keeps whose it is, so a Projeto, a person or a company that leaves takes its
 * conversations with it.
 */
export function createConversations(deps: Deps) {
  return Object.freeze({
    open: (person: Person, input: Opening) => open(deps, person, input),
    find: (
      person: Person,
      input: { companyId: CompanyId; conversationId: ConversationId },
    ) => find(deps, person, input),
    list: (
      person: Person,
      input: { companyId: CompanyId; projectId: ProjectId | undefined; agent: ConversationAgent },
    ) => list(deps, person, input),
    release: (scope: ConversationReleaseScope) => release(deps, scope),
  })
}

export type Conversations = ReturnType<typeof createConversations>
