import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { fakeBridges } from '../../infra/cloudflare/test-cloudflare-bridges.ts'
import { NAMES, PASSWORD_SENTINEL } from '../../modules/connectors/test-database-connections.ts'
import { lakeWorld } from '../../modules/lakehouse/provisioning/test-lake.ts'
import { call, post } from '../../testing/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'

async function companyWithBridges(t: TestContext) {
  const cloudflare = await fakeBridges(t)
  const { hub, ana, davi, a } = await lakeWorld(t, undefined, {
    outside: () => ({ bridges: cloudflare.bridges }),
    lookup4: async (host) => NAMES[host] ?? [],
  })
  function link(name: string) {
    return post(hub, davi, `/api/companies/${a.companyId}/connections`, {
      connector: 'postgresql',
      name,
      reach: 'CLOUDFLARE',
      credential: {
        host: '10.0.0.5',
        port: '5432',
        database: 'vendas',
        user: 'leitor',
        password: PASSWORD_SENTINEL,
      },
    })
  }
  function remove() {
    return call(hub, ana, 'DELETE', `/api/clients/${a.companyId}`, { name: a.name, revision: 0 })
  }
  return { cloudflare, hub, link, remove }
}

test('cliente: excluir o cliente apaga a ponte de cada ligação; o que a Cloudflare recusa deixa o cliente', async (t) => {
  const { cloudflare, hub, link, remove } = await companyWithBridges(t)
  const made = await link('Banco')
  assert.equal(made.statusCode, 201, made.body)
  cloudflare.fail()
  const first = await remove()
  assert.equal(codeOf(first), 'CLIENT_DELETION_PENDING', JSON.stringify(hub.errors))
  assert.equal(cloudflare.held().length, 5)
  cloudflare.up()
  assert.equal((await remove()).statusCode, 204)
  assert.deepEqual(cloudflare.held(), [])
  assert.deepEqual(await hub.test.asOwner('select * from connectors.database_reach'), [])
})

test('excluir o cliente durante uma ligação espera por ela e apaga a ponte', async (t) => {
  const { cloudflare, hub, link, remove } = await companyWithBridges(t)
  const { promise: calling, resolve: started } = Promise.withResolvers<void>()
  cloudflare.during('POST', 'cfd_tunnel', async () => started())
  cloudflare.slow(300)
  const linking = link('Banco')
  await calling
  const removed = await remove()
  assert.equal((await linking).statusCode, 201)
  assert.equal(removed.statusCode, 204, removed.body)
  assert.deepEqual(cloudflare.held(), [])
  assert.deepEqual(await hub.test.asOwner('select * from connectors.database_reach'), [])
})

test('uma ponte ligada durante a exclusão segura o cliente até o mesmo pedido apagá-la', async (t) => {
  const { cloudflare, hub, link, remove } = await companyWithBridges(t)
  assert.equal((await link('Banco')).statusCode, 201)
  // A link admitted before the mark, committing after the release read the bridges.
  cloudflare.during('DELETE', 'dns_records', async () => {
    const late = randomUUID()
    await hub.test.asOwner(
      `insert into connectors.connection
         select (jsonb_populate_record(c, jsonb_build_object('id', $1::uuid, 'name', 'Outro',
           'slug', 'outro', 'attempt_key', gen_random_uuid()))).* from connectors.connection c`,
      [late],
    )
    await hub.test.asOwner(
      `insert into connectors.database_reach
         select (jsonb_populate_record(r, jsonb_build_object('connection_id', $1::uuid))).*
         from connectors.database_reach r limit 1`,
      [late],
    )
  })
  assert.equal(codeOf(await remove()), 'CLIENT_DELETION_PENDING')
  assert.equal((await remove()).statusCode, 204)
  assert.deepEqual(await hub.test.asOwner('select * from connectors.database_reach'), [])
})
