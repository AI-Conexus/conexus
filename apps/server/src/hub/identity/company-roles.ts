import { randomUUID } from 'node:crypto'
import type { CompanyId, Role } from '@conexus/hub-api'
import { fixedNameOf, isFixedRole, ROLE_LABELS } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { RoleSet } from './roles.ts'
import { organizationRole } from './tables.ts'

/** The rows the company's two editable roles start with: every read of the kit (founder, B1). */
export function seededRoles(set: RoleSet, companyId: CompanyId) {
  const permission = JSON.stringify(set.allReads)
  return (['developer', 'member'] as const).map((role) => ({
    id: randomUUID(),
    organizationId: companyId,
    role,
    permission,
    label: ROLE_LABELS[role],
    createdAt: new Date(),
  }))
}

/** Gives a company its developer's and member's rows; a company that has them keeps them. */
export async function seedRoles(set: RoleSet, tx: CommandTx, companyId: CompanyId): Promise<void> {
  await tx.insert(organizationRole).values(seededRoles(set, companyId)).onConflictDoNothing()
}

/** A role the company holds: a fixed one, or a row of its own; anything else is `ROLE_NOT_FOUND`. */
export async function checkRoleExists(
  tx: ReadTx,
  input: { companyId: CompanyId; role: Role },
): Promise<void> {
  if (isFixedRole(input.role)) return
  const [found] = await tx
    .select({ id: organizationRole.id })
    .from(organizationRole)
    .where(
      and(
        eq(organizationRole.organizationId, input.companyId),
        eq(organizationRole.role, input.role),
      ),
    )
  if (found === undefined) throw new Failure('ROLE_NOT_FOUND')
}

/** The name a person reads for a role of the company, for the mail that gives it. */
export async function roleLabelOf(
  tx: ReadTx,
  input: { companyId: CompanyId; role: Role },
): Promise<string> {
  const fixed = fixedNameOf(input.role)
  if (fixed !== undefined) return ROLE_LABELS[fixed]
  const [found] = await tx
    .select({ label: organizationRole.label })
    .from(organizationRole)
    .where(
      and(
        eq(organizationRole.organizationId, input.companyId),
        eq(organizationRole.role, input.role),
      ),
    )
  if (found === undefined) throw new Failure('ROLE_NOT_FOUND')
  return found.label
}
