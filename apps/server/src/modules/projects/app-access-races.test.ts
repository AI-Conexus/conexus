import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memberOn, removeMemberOf } from '../../platform/identity/test-library.ts'
import { demote, revokedMidway } from '../../platform/identity/test-races.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import type { Person } from '../../testing/test-hub.ts'
import { CARLA, call, personOn } from '../../testing/test-hub.ts'
import { browser, handoff, PEDIDOS } from '../apps/test-handoff.ts'
import { accessBody, appCompany } from './test-app-company.ts'

test('trocar e tirar com o papel tirado ao mesmo tempo: a empresa trava antes da admissão, a retirada espera e nada se prende (40P01)', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId, access } = c
  const carla = await personOn(hub, CARLA)
  await c.admit(carla, CARLA.email, 'vendedor')
  const one = `${access}/${carla.id}`
  const held = 'select 1 from auth.member where company_id = $1 and user_id = $2 for update'
  for (const [name, status, request] of [
    [
      'trocar',
      200,
      (bia: Person) => call(hub, bia, 'PUT', one, accessBody('gerente', { role: 'vendedor' })),
    ],
    ['tirar', 204, (bia: Person) => call(hub, bia, 'DELETE', one)],
  ] as const) {
    const email = `${name}@example.test`
    const bia = await memberOn(hub, companyId, { name: `Bia ${name}`, email }, 'admin')
    const [asked, taken] = await revokedMidway(
      hub,
      { text: held, values: [companyId, bia.id] },
      () => request(bia),
      () => demote(hub, ana, companyId, bia),
    )
    assert.deepEqual([asked.statusCode, taken.statusCode], [status, 200], `${name}: ${asked.body}`)
  }
})

test('pôr e sair: Dora põe Caio na lista enquanto Ana o tira da empresa; depois das duas, ele não tem linha nem abre o app', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId, projectId, projects, access } = c
  function person(name: string, role: string) {
    return memberOn(hub, companyId, { name, email: `${name.toLowerCase()}@example.test` }, role)
  }
  const dora = await person('Dora', 'developer')
  const shared = await call(hub, ana, 'PUT', `${projects}/${projectId}/people/${dora.id}`)
  assert.equal(shared.statusCode, 204, shared.body)
  // An invitation sent before Caio joined is still open: the PUT cancels it after it held his
  // membership, and the owner's lock on it stops the PUT there, before its commit.
  const pending = await c.invite(ana, 'caio@example.test', 'vendedor')
  assert.equal(pending.statusCode, 201, pending.body)
  const caio = await person('Caio', 'member')
  const [put, removed] = await withOwnerLock(
    hub.test,
    'select 1 from projects.app_invitation where company_id = $1 for update',
    [companyId],
    async (release) => {
      const putting = call(hub, dora, 'PUT', `${access}/${caio.id}`, accessBody('vendedor'))
      await queued(hub.test, 1, putting)
      const removing = removeMemberOf(hub, ana, companyId, caio.id)
      await queued(hub.test, 2, removing)
      await release()
      return Promise.all([putting, removing])
    },
  )
  assert.deepEqual([put.statusCode, removed.statusCode], [200, 200], `${put.body} ${removed.body}`)
  assert.deepEqual(await hub.test.asOwner('select person_id from projects.app_access'), [])
  const opened = await handoff(hub, caio, { host: PEDIDOS, binding: browser().hash })
  assert.equal(opened.statusCode, 404, opened.body)
})

test('quem saiu da lista não volta quando outro salva o papel de uma tela antiga: 412, sem linha no registro', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId, access } = c
  const bia = await memberOn(
    hub,
    companyId,
    { name: 'Bia Lima', email: 'bia@example.test' },
    'admin',
  )
  const one = `${access}/${c.bruno.id}`
  assert.equal((await call(hub, ana, 'PUT', one, accessBody('vendedor'))).statusCode, 200)
  assert.equal((await call(hub, ana, 'DELETE', one)).statusCode, 204)
  const lines = "select 1 from audit.admin_entry where kind = 'APP_ACCESS_CHANGED'"
  const before = await hub.test.asOwner(lines)

  const stale = await call(hub, bia, 'PUT', one, accessBody('gerente', { role: 'vendedor' }))

  assert.equal(stale.statusCode, 412, stale.body)
  assert.equal(Object(stale.json()).code, 'WRITE_STALE')
  assert.deepEqual(await hub.test.asOwner('select 1 from projects.app_access'), [])
  assert.deepEqual(await hub.test.asOwner(lines), before)
})
