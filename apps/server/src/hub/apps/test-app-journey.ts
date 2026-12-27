import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import type { TestContext } from 'node:test'
import type { AppProps } from '@conexus/app-contract'
import { serveApp } from '@conexus/app-contract'
import { APP_SESSION_HEADER } from '@conexus/contracts'
import { z } from 'zod'
import { codeOf, memberOn, plantCompany } from '../../platform/identity/test-library.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { ANA_OWNER, BRUNO, call, hubWithMail, personOn, post } from '../../testing/test-hub.ts'
import { createCompanyDatabase } from './postgres/test-company-postgres.ts'
import { browser, handoff, PEDIDOS } from './test-handoff.ts'
import { folder, send } from './test-versions.ts'

export const ROLES = [
  { name: 'vendedor', label: 'Vendedor' },
  { name: 'gerente', label: 'Gerente' },
]
export const EDU = { name: 'Edu Melo', email: 'edu@example.test' }
export const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }

/**
 * Empresa A with Ana its owner and Bruno a member, mail going to a fake, and the Projeto Pedidos
 * published with ROLES; `release` publishes another version of a Projeto, `give` has a person
 * take an app with a role, through the Hub's routes.
 */
export async function appCompany(t: TestContext) {
  const hub = await hubWithMail(t)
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
  function invite(email: string, role: string | null, id = projectId) {
    return post(hub, ana, `${projects}/${id}/access/invitations`, { email, role })
  }
  async function give(person: Person, email: string, role: string | null, id = projectId) {
    const invited = await invite(email, role, id)
    assert.equal(invited.statusCode, 201, invited.body)
    const invitationId = String(Object(invited.json()).invitation.id)
    const url = `/api/invitations/${invitationId}/acceptance`
    const accepted = await call(hub, person, 'PUT', url, { revision: 0 })
    assert.equal(accepted.statusCode, 200, accepted.body)
    return invitationId
  }
  return {
    ...{ hub, ana, bruno, companyId, projectId, projects, projectNamed, release },
    ...{ invite, give },
  }
}

export type AppCompany = Awaited<ReturnType<typeof appCompany>>

export async function sessionOf(hub: Hub, person: Person, host: string) {
  const { binding, hash } = browser()
  const made = await handoff(hub, person, { host, binding: hash })
  assert.equal(made.statusCode, 303, made.body)
  const code = String(new URL(String(made.headers.location)).searchParams.get('code'))
  const redeemed = await hub.edge.inject({
    method: 'POST',
    url: '/api/app-sessions',
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify({ host, code, binding }),
  })
  assert.equal(redeemed.statusCode, 201)
  return String(Object(redeemed.json()).session)
}

export function check(hub: Hub, host: string, session: string) {
  return hub.edge.inject({
    method: 'GET',
    url: `/api/app-sessions/current?host=${host}`,
    headers: { [APP_SESSION_HEADER]: session },
  })
}

export async function accessOf(hub: Hub, host: string, session: string) {
  const checked = await check(hub, host, session)
  assert.equal(checked.statusCode, 200, checked.body)
  return Object(checked.json()).caller.access
}

export function refused(response: { statusCode: number; json(): unknown }) {
  return [response.statusCode, codeOf(response)]
}

export async function peopleOf(c: AppCompany, id = c.projectId) {
  const read = await call(c.hub, c.ana, 'GET', `${c.projects}/${id}/access`)
  assert.equal(read.statusCode, 200, read.body)
  return Object(read.json()).people
}

// The operations of the version that no longer declares `gerente`.
const operations = {
  listar: {
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
    roles: 'everyone' as const,
  },
  criar: { input: z.object({}), output: z.object({ ok: z.boolean() }), roles: ['vendedor'] },
  gerenciar: { input: z.object({}), output: z.object({ ok: z.boolean() }), roles: ['gerente'] },
}
function ok() {
  return { ok: true }
}
const handlers = { listar: ok, criar: ok, gerenciar: ok }

export async function run(caller: AppProps['caller'], name: string) {
  const roles = { vendedor: 'Vendedor', gerente: 'Gerente' }
  const app = serveApp({ operations, handlers, roles })
  const request = new Request(`https://${PEDIDOS}.example/api/${name}`, {
    method: 'POST',
    body: '{}',
  })
  const db = { query: async () => ({ rows: [] }), batch: async () => ({ results: [] }) }
  const connectors = {
    call: async () => ({ kind: 'NOT_GRANTED' as const }),
    connections: async () => ({ kind: 'OK' as const, names: [] }),
  }
  const answered = await app.fetch(request, {}, { props: { caller, db, connectors } })
  const code: unknown = Object(await answered.json()).code
  return { status: answered.status, code }
}
