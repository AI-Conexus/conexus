import { z } from 'zod'

/**
 * A connector operation's id, the kit's own form (`connector-sdk`'s `operation.ts`); the Hub finds it in the kit
 * through the connectors' door, which alone may read the kit (security S36).
 */
export const OperationId = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]{1,39}$/)
  .brand('OperationId')
export type OperationId = z.infer<typeof OperationId>
