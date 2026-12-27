import { OperationId } from '@conexus/contracts'
import type { RolesWorld } from '../../hub/data/test-company.ts'
import type { Consumer, ConsumerContext } from './index.ts'

export type Scenario = Readonly<{
  /** The context Bruno converses in, for the consumer, as the conversation tells the door. */
  context: (w: RolesWorld) => Promise<ConsumerContext>
  revokedBy: readonly ('ROLE' | 'DECLARATION')[]
  /** What the Registro calls the consumer (record.ts AGENT_OF). */
  agent: 'ASSISTANT' | 'BUILDER' | 'CONSTRUTOR' | 'AGENT'
}>

export async function released(w: RolesWorld) {
  const { companyId, anaId, projectId, connectionId } = w.on
  await w.on.hub.connectors.grants.grant({
    companyId,
    person: { id: anaId },
    projectId,
    connectionId,
  })
  return projectId
}

function pedidos(w: RolesWorld) {
  return [{ connectionId: w.on.connectionId, operation: OperationId.parse('pedidos') }]
}

export const SCENARIOS = {
  assistant: {
    context: async (w) => ({
      ...{ consumer: 'assistant', companyId: w.on.companyId, personId: w.brunoId },
      place: { kind: 'COMPANY' },
      choice: { kind: 'CHOSEN', connections: [w.on.connectionId] },
    }),
    revokedBy: ['ROLE'],
    agent: 'ASSISTANT',
  },
  builder: {
    context: async (w) => ({
      ...{ consumer: 'builder', companyId: w.on.companyId, personId: w.brunoId },
      projectId: await released(w),
    }),
    revokedBy: ['ROLE'],
    agent: 'BUILDER',
  },
  construtor: {
    context: async (w) => ({
      ...{ consumer: 'construtor', companyId: w.on.companyId, personId: w.brunoId },
      projectId: await released(w),
    }),
    revokedBy: ['ROLE'],
    agent: 'CONSTRUTOR',
  },
  agent: {
    context: async (w) => ({
      ...{ consumer: 'agent', companyId: w.on.companyId, personId: w.brunoId },
      place: { kind: 'PROJECT', projectId: await released(w) },
      declared: pedidos(w),
      choice: { kind: 'CHOSEN', connections: [w.on.connectionId] },
    }),
    revokedBy: ['ROLE', 'DECLARATION'],
    agent: 'AGENT',
  },
} satisfies Record<Consumer, Scenario>
