import { z } from 'zod'

/** An agent's id, in a file of its own so that the contracts share it without a cycle. */
export const AgentId = z.uuid().brand('AgentId')
export type AgentId = z.infer<typeof AgentId>
