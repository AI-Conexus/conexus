import { BRUNO } from '../identity/test-hub.ts'
import { companyOn, memberOn } from '../identity/test-library.ts'

/** Empresa Teste with Ana its owner and Bruno a member. */
export async function companyWithMember(t: Parameters<typeof companyOn>[0]) {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await memberOn(hub, companyId, BRUNO, 'member')
  return { hub, ana, bruno, companyId, projects: `/api/companies/${companyId}/projects` }
}
