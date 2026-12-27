import type { Role } from '@conexus/contracts'
import { roleLabel } from '../../../platform/role-label.ts'

export function RoleBadge({ role }: { role: Role }) {
  return <span className="shrink-0 text-label text-text-2">{roleLabel(role)}</span>
}
