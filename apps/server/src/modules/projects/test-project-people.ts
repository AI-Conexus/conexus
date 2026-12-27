import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { CompanyId } from '@conexus/contracts'
import { memberOn, plantCompany } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import { ANA_OWNER, call, hubWithLog, personOn, post } from '../../testing/test-hub.ts'

export const RUI = { name: 'Rui Prado', email: 'rui@example.test' }
export const DORA = { name: 'Dora Neves', email: 'dora@example.test' }
export const BIA = { name: 'Bia Lopes', email: 'bia@example.test' }
export const CAIO = { name: 'Caio Mota', email: 'caio@example.test' }
export const EVA = { name: 'Eva Ramos', email: 'eva@example.test' }

/**
 * Part 2 of access's company: Ana its owner, Rui an administrator, Dora and Bia developers, Caio a
 * member, and Vendas, the Projeto Dora creates.
 */
export async function projectPeople(t: TestContext) {
  const hub = await hubWithLog(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id, 'Empresa A', 'empresa-a'))
  const rui = await memberOn(hub, companyId, RUI, 'admin')
  const dora = await memberOn(hub, companyId, DORA, 'developer')
  const bia = await memberOn(hub, companyId, BIA, 'developer')
  const caio = await memberOn(hub, companyId, CAIO, 'member')
  const projects = `/api/companies/${companyId}/projects`
  const made = await post(hub, dora, projects, { name: 'Vendas' })
  assert.equal(made.statusCode, 201, made.body)
  const projectId = String(Object(made.json()).project.id)
  const vendas = `${projects}/${projectId}`
  const people = `${vendas}/people`
  function share(actor: Person, person: Person) {
    return call(hub, actor, 'PUT', `${people}/${person.id}`)
  }
  function unshare(actor: Person, person: Person) {
    return call(hub, actor, 'DELETE', `${people}/${person.id}`)
  }
  return {
    hub,
    companyId,
    ana,
    rui,
    dora,
    bia,
    caio,
    projects,
    projectId,
    vendas,
    people,
    share,
    unshare,
  }
}
