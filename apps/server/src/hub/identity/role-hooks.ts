import { APIError } from '@better-auth/core/error'
import {
  COMPANY_CODES,
  CompanyId,
  FIXED_ROLES,
  isFixedRole,
  ROLE_LABEL_MAX,
  ROLE_LABELS,
} from '@conexus/hub-api'
import { getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'
import type { HookContext } from './member-hooks.ts'
import type { RoleSet, Statements } from './roles.ts'

const CREATE_ROLE_PATH = '/organization/create-role'
const UPDATE_ROLE_PATH = '/organization/update-role'
const DELETE_ROLE_PATH = '/organization/delete-role'

type Code = keyof typeof COMPANY_CODES

function refused(code: Code | 'ROLE_NAME_IS_ALREADY_TAKEN'): never {
  const message =
    code === 'ROLE_NAME_IS_ALREADY_TAKEN' ? 'That role name is already taken' : COMPANY_CODES[code]
  throw APIError.from('BAD_REQUEST', { code, message })
}

/** The Hub keeps one role per person: the library's list of roles, comma-joined, is refused. */
export function refuseRoleList(role: unknown): void {
  if (String(role).includes(','))
    throw APIError.from('BAD_REQUEST', {
      code: 'ROLE_LIST_REFUSED',
      message: COMPANY_CODES.ROLE_LIST_REFUSED,
    })
}

/** The library's member endpoint, before it writes: one role per person. */
export const oneRoleHooks = {
  beforeUpdateMemberRole: async (data: { newRole: unknown }) => refuseRoleList(data.newRole),
}

/** The stored name of a role: its label, lowercase and without accent or space. */
function roleNameOf(label: string): string {
  return label
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
}

/** The stored names of the fixed roles as a person reads them: a role of the company's own may not take one. */
const FIXED_NAMES = new Set(FIXED_ROLES.map((role) => roleNameOf(ROLE_LABELS[role])))

const Permission = z.record(z.string(), z.array(z.string()))
const Label = z.string().trim().min(1).max(ROLE_LABEL_MAX)
const Target = z.union([
  z
    .object({ roleName: z.string().min(1) })
    .transform((one) => ({ field: 'role', value: one.roleName })),
  z.object({ roleId: z.string().min(1) }).transform((one) => ({ field: 'id', value: one.roleId })),
])
const Create = z.object({
  organizationId: CompanyId.optional(),
  permission: Permission,
  additionalFields: z.object({ label: z.string() }),
})
const Update = z
  .object({
    organizationId: CompanyId.optional(),
    data: z.object({
      permission: Permission.optional(),
      roleName: z.unknown().optional(),
      label: z.string().optional(),
    }),
  })
  .and(Target)
const Delete = z.object({ organizationId: CompanyId.optional() }).and(Target)
const Row = z.object({ role: z.string() })
const Invited = z.object({ role: z.string(), expiresAt: z.date() })

/**
 * What a company's own role holds. The library checks that a resource exists and that the creator
 * holds each action, so the Hub's rule is added before it: only connectors' operations the kit
 * has, besides the member's base the hook gives a role of the company's own, and the one action
 * that publishes a write that runs without asking, which only the developer's row may hold
 * (step 24.5, D1-a). A hook cannot take a key out of the body, so it refuses instead.
 */
function checked(set: RoleSet, permission: Statements, target: string | undefined): Statements {
  for (const [resource, actions] of Object.entries(permission)) {
    if (resource === 'agent') {
      if (target !== 'developer') refused('UNATTENDED_NOT_BUILDER')
      continue
    }
    if (!resource.startsWith('connector_')) refused('ROLE_PERMISSION_REFUSED')
    const connector = set.kit.find((one) => one.resource === resource)
    const known = new Set(connector?.operations.map((operation) => operation.id))
    if (connector === undefined || actions.some((action) => !known.has(action))) {
      refused('ROLE_CONNECTOR_UNKNOWN')
    }
  }
  const own = target === undefined || !isFixedRole(target)
  const base: Statements = own
    ? Object.fromEntries(
        Object.entries(set.memberBase).map(([key, actions]) => [key, [...actions]]),
      )
    : {}
  return { ...base, ...permission }
}

async function organizationOf(ctx: HookContext, given: CompanyId | undefined) {
  const session = await getSessionFromCtx(ctx)
  const active = session?.session.activeOrganizationId
  const organizationId = given ?? (active == null ? undefined : CompanyId.parse(active))
  if (session === null || organizationId === undefined) return undefined
  const member = await ctx.context.adapter.findOne({
    model: 'member',
    where: [
      { field: 'organizationId', value: organizationId },
      { field: 'userId', value: session.user.id },
    ],
  })
  return member === null ? undefined : organizationId
}

async function roleRowOf(
  ctx: HookContext,
  organizationId: CompanyId,
  target: { field: string; value: string },
) {
  const found = await ctx.context.adapter.findOne({
    model: 'organizationRole',
    where: [{ field: 'organizationId', value: organizationId }, target],
  })
  return Row.safeParse(found).data
}

/**
 * The library's role endpoints, with what only the Hub knows: the stored name comes from the label
 * a person wrote, a company's own role keeps the member's base besides its connectors, nothing but
 * connectors reaches a role, the stored name never changes (members hold it), and a role an open
 * invitation gives is not deleted. The body the hook returns replaces the request's
 * (`api/dispatch.mjs:232-241`), and the library validates it again.
 */
export function roleHooks(set: RoleSet) {
  function beforeCreate(ctx: HookContext) {
    const body = Create.safeParse(ctx.body)
    if (!body.success) refused('ROLE_REQUEST_INVALID')
    const label = Label.safeParse(body.data.additionalFields.label)
    const role = label.success ? roleNameOf(label.data) : ''
    if (!label.success || role === '') refused('ROLE_LABEL_INVALID')
    if (FIXED_NAMES.has(role)) refused('ROLE_NAME_IS_ALREADY_TAKEN')
    const permission = checked(set, body.data.permission, undefined)
    return { context: { body: { role, permission, additionalFields: { label: label.data } } } }
  }

  async function beforeUpdate(ctx: HookContext) {
    const body = Update.safeParse(ctx.body)
    if (!body.success) refused('ROLE_REQUEST_INVALID')
    const { data } = body.data
    if (data.roleName !== undefined) refused('ROLE_NAME_CHANGE_REFUSED')
    if (data.label !== undefined) {
      const label = Label.safeParse(data.label)
      const role = label.success ? roleNameOf(label.data) : ''
      if (role === '') refused('ROLE_LABEL_INVALID')
      if (FIXED_NAMES.has(role)) refused('ROLE_NAME_IS_ALREADY_TAKEN')
    }
    const organizationId = await organizationOf(ctx, body.data.organizationId)
    if (organizationId === undefined) return
    const row = await roleRowOf(ctx, organizationId, body.data)
    if (row === undefined || data.permission === undefined) return
    const permission = checked(set, data.permission, row.role)
    return { context: { body: { data: { permission } } } }
  }

  async function beforeDelete(ctx: HookContext) {
    const body = Delete.safeParse(ctx.body)
    if (!body.success) refused('ROLE_REQUEST_INVALID')
    const organizationId = await organizationOf(ctx, body.data.organizationId)
    if (organizationId === undefined) return
    const row = await roleRowOf(ctx, organizationId, body.data)
    if (row === undefined || isFixedRole(row.role)) return
    const invitations = z.array(Invited).parse(
      await ctx.context.adapter.findMany({
        model: 'invitation',
        where: [
          { field: 'organizationId', value: organizationId },
          { field: 'status', value: 'pending' },
          { field: 'role', value: row.role },
        ],
      }),
    )
    if (invitations.some((one) => one.expiresAt > new Date())) refused('ROLE_HELD_BY_INVITATION')
  }

  const hooks: Record<string, (ctx: HookContext) => unknown> = {
    [CREATE_ROLE_PATH]: beforeCreate,
    [UPDATE_ROLE_PATH]: beforeUpdate,
    [DELETE_ROLE_PATH]: beforeDelete,
  }
  return hooks
}
