import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeBridges } from '../../platform/test-cloudflare-bridges.ts'
import { NAMES, PASSWORD_SENTINEL } from '../connectors/test-database-connections.ts'
import { call, post } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import { lakeWorld } from '../lake/test-lake.ts'

test('cliente: excluir o cliente apaga a ponte de cada ligação; o que a Cloudflare recusa deixa o cliente', async (t) => {
  const cloudflare = await fakeBridges(t)
  const { hub, ana, davi, a } = await lakeWorld(t, undefined, {
    outside: () => ({ bridges: cloudflare.bridges }),
    lookup4: async (host) => NAMES[host] ?? [],
  })
  const made = await post(hub, davi, `/api/companies/${a.companyId}/connections`, {
    connector: 'postgresql',
    name: 'Banco',
    reach: 'CLOUDFLARE',
    credential: {
      host: '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: PASSWORD_SENTINEL,
    },
  })
  assert.equal(made.statusCode, 201, made.body)
  function remove() {
    return call(hub, ana, 'DELETE', `/api/clients/${a.companyId}`, { name: a.name, revision: 0 })
  }
  cloudflare.fail()
  const first = await remove()
  assert.equal(codeOf(first), 'CLIENT_DELETION_PENDING', JSON.stringify(hub.errors))
  assert.equal(cloudflare.held().length, 5)
  cloudflare.up()
  assert.equal((await remove()).statusCode, 204)
  assert.deepEqual(cloudflare.held(), [])
  assert.deepEqual(await hub.test.asOwner('select * from connectors.database_reach'), [])
})
