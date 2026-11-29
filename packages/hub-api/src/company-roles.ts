import { z } from 'zod'
import { Role } from './roles.ts'
import { OperationId } from './tools.ts'

/** A connector's id, the kit's own form (`packages/connectors/src/kernel/definition.ts`); the server checks it against the kit. */
export const ConnectorId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,31}$/)
  .brand('ConnectorId')
export type ConnectorId = z.infer<typeof ConnectorId>

/**
 * The id of a role's row in `auth.organization_role`: the library's 32 letters and digits, or the
 * uuid of the two seeded rows. Its shape alone: the length its login may take is the server's to check.
 */
export const RoleId = z
  .string()
  .regex(/^[A-Za-z0-9-]+$/)
  .brand('RoleId')
export type RoleId = z.infer<typeof RoleId>

/** What a role uses of each connector: the ids of the operations, by connector. */
export const RoleConnectors = z.record(ConnectorId, z.array(OperationId))
export type RoleConnectors = z.infer<typeof RoleConnectors>

/** `ALL` is the owner and the administrator, `EDITABLE` the developer and the member, `CUSTOM` the company's own. */
export const RoleKind = z.enum(['ALL', 'EDITABLE', 'CUSTOM'])
export type RoleKind = z.infer<typeof RoleKind>

export const ROLE_LABEL_MAX = 40

export const RoleView = z.object({
  role: Role,
  label: z.string(),
  kind: RoleKind,
  connectors: RoleConnectors,
  /** Whether the role publishes an agent whose write runs without asking (step 24.5, D1-a): the owner and the administrator always, the developer when the company's row adds it, no other role. */
  unattended: z.boolean(),
  members: z.number().int().nonnegative(),
})
export type RoleView = z.infer<typeof RoleView>

export const RoleCreate = z.object({
  label: z.string().trim().min(1).max(ROLE_LABEL_MAX),
  connectors: RoleConnectors,
})
export type RoleCreate = z.infer<typeof RoleCreate>

export const RoleChange = z.object({
  connectors: RoleConnectors,
  unattended: z.boolean().optional(),
})
export type RoleChange = z.infer<typeof RoleChange>
