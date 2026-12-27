import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appHostOf, HostLabel } from '@conexus/contracts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { TEST_APPS_DOMAIN } from '../../testing/test-database.ts'
import { CARLA, call, personOn } from '../../testing/test-hub.ts'
import { PEDIDOS } from '../apps/test-handoff.ts'
import { accessBody, appCompany } from './test-app-company.ts'

test('"Seus apps": os apps da empresa em cuja lista a pessoa está, com o endereço', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, bruno, companyId, projectId, access } = c
  const url = `/api/companies/${companyId}/apps`
  async function mine() {
    const read = await call(hub, bruno, 'GET', url)
    assert.equal(read.statusCode, 200, read.body)
    return Object(read.json()).apps
  }
  assert.deepEqual(await mine(), [])
  const put = await call(hub, ana, 'PUT', `${access}/${bruno.id}`, accessBody('vendedor'))
  assert.equal(put.statusCode, 200, put.body)
  const address = appHostOf({ label: HostLabel.parse(PEDIDOS), appsDomain: TEST_APPS_DOMAIN })
  assert.deepEqual(await mine(), [{ projectId, projectName: 'Pedidos', address }])
  // Each reads their own rows only, and who is outside the company reads none of its apps.
  assert.deepEqual(Object((await call(hub, ana, 'GET', url)).json()).apps, [])
  const carla = await personOn(hub, CARLA)
  await c.admit(carla, CARLA.email, 'gerente')
  const outsider = await call(hub, carla, 'GET', url)
  assert.deepEqual([outsider.statusCode, codeOf(outsider)], [404, 'NOT_FOUND'])
  await hub.test.asOwner('update projects.project set deleting_since = now() where id = $1', [
    projectId,
  ])
  assert.deepEqual(await mine(), [])
})
