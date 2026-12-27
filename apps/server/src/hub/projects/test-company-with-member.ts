import { companyOn, memberOn } from '../../platform/identity/test-library.ts'
import { BRUNO } from '../../testing/test-hub.ts'

/** Empresa Teste with Ana its owner and Bruno with the role given, a member's by default. */
export async function companyWithMember(t: Parameters<typeof companyOn>[0], role = 'member') {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await memberOn(hub, companyId, BRUNO, role)
  return { hub, ana, bruno, companyId, projects: `/api/companies/${companyId}/projects` }
}
