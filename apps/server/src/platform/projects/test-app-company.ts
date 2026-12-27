import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import type { TestContext } from 'node:test'
import { createCompanyDatabase } from '../../modules/apps/postgres/test-company-postgres.ts'
import { folder, send } from '../../modules/apps/test-versions.ts'
import type { Person } from '../../testing/test-hub.ts'
import { ANA_OWNER, BRUNO, call, hubWithMail, personOn, post } from '../../testing/test-hub.ts'
import { memberOn, plantCompany } from '../identity/test-library.ts'

export const ROLES = [
  { name: 'vendedor', label: 'Vendedor' },
  { name: 'gerente', label: 'Gerente' },
]
/** What the screen sends to put a person at `role`, from their row as it showed it; none: not listed. */
export function accessBody(
  role: string | null,
  seen?: { role: string | null; everyRole?: boolean },
) {
  return {
    from: { access: seen ? { role: seen.role, everyRole: seen.everyRole ?? false } : null },
    set: { access: { role, everyRole: false } },
  }
}

/**
 * Empresa A with Ana its owner and Bruno a member, mail going to a fake, and the Projeto Pedidos
 * with a published version that declares ROLES; `release` publishes another version of a Projeto.
 */
export async function appCompany(t: TestContext) {
  const hub = await hubWithMail(t)
  const { mail } = hub
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id, 'Empresa A', 'empresa-a')
  const bruno = await memberOn(hub, companyId, BRUNO, 'member')
  const projects = `/api/companies/${companyId}/projects`
  async function projectNamed(name: string) {
    const made = await post(hub, ana, projects, { name })
    assert.equal(made.statusCode, 201, made.body)
    return String(Object(made.json()).project.id)
  }
  const projectId = await projectNamed('Pedidos')
  const [neonProject] = hub.neon.projects()
  if (neonProject === undefined) throw new Error('no company database')
  hub.neon.ownedBy(neonProject.id, await createCompanyDatabase(t))
  const subject = { t, hub, projects, projectId }
  async function release(id: string, roles?: typeof ROLES) {
    const color = `#${randomBytes(3).toString('hex')}`
    const sent = await send(subject, ana, folder(roles ? { roles } : {}, color), { projectId: id })
    assert.ok(sent.number !== undefined)
    const published = await call(hub, ana, 'PUT', `${projects}/${id}/published-version`, {
      number: sent.number,
    })
    assert.equal(published.statusCode, 200, published.body)
  }
  await release(projectId, ROLES)
  const access = `${projects}/${projectId}/access`
  function invite(by: Person, email: string, role: string | null, key?: string, at = access) {
    return post(hub, by, `${at}/invitations`, { email, role }, key)
  }
  async function accept(person: Person, invitationId: string) {
    const url = `/api/invitations/${invitationId}/acceptance`
    const accepted = await call(hub, person, 'PUT', url, { revision: 0 })
    assert.equal(accepted.statusCode, 200, accepted.body)
  }
  /** The person is invited to the Projeto by Ana and accepts. */
  async function admit(person: Person, email: string, role: string | null, at = access) {
    const invited = await invite(ana, email, role, undefined, at)
    assert.equal(invited.statusCode, 201, invited.body)
    await accept(person, String(Object(invited.json()).invitation.id))
  }
  return {
    ...{ hub, mail, ana, bruno, companyId, projectId, projects, access, projectNamed, release },
    ...{ invite, accept, admit },
  }
}
