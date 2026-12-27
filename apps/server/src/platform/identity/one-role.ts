import { APIError } from '@better-auth/core/error'
import { COMPANY_CODES } from '@conexus/contracts'

/**
 * A member holds one role: the library accepts a list and stores it comma-joined, whose
 * `hasPermission` sums them (`organization/permission.mjs`), so the Hub's hooks refuse it.
 */
export function refuseRoleList(role: unknown): void {
  if (String(role).includes(','))
    throw APIError.from('BAD_REQUEST', {
      code: 'ROLE_LIST_REFUSED',
      message: COMPANY_CODES.ROLE_LIST_REFUSED,
    })
}

/** The library's member endpoint, before it writes. */
export const oneRoleHooks = {
  beforeUpdateMemberRole: async (data: { newRole: unknown }) => refuseRoleList(data.newRole),
}
