import type { Role } from '@conexus/contracts'
import { i18n } from './i18n.ts'

/** A role's name in the language shown; `ROLE_LABELS` of @conexus/contracts is the server's and the mail's. */
export function roleLabel(role: Role): string {
  return i18n.t(`roles.${role}`)
}
