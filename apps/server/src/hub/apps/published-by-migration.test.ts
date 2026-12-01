import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { pedidos } from '../requests/test-requests.ts'

// The step C migration that names who answers for the apps published before it (decision 2a).
const FILL = readFile(
  new URL(
    '../../../migrations/20261130153743_app_published_by_fill/migration.sql',
    import.meta.url,
  ),
  'utf8',
)

test('a migração dá o app a quem aprovou o pedido da versão publicada; sem pedido aprovado, fica sem quem responda', async (t) => {
  const on = await pedidos(t, 3)
  const { ana, bruno, carla } = on
  async function migrated() {
    await on.hub.test.asOwner('update apps.app set published_by = null')
    await on.hub.test.asOwner(await FILL)
    return on.publisher()
  }
  const two = await on.asked(bruno, 2)
  assert.equal((await on.decide(carla, two, { decision: 'APPROVE' })).statusCode, 200)
  assert.equal(await migrated(), 'Carla Dias')
  // Ana published 3 herself: the request for 3 was declined, the approved one is of another version.
  const three = await on.asked(bruno, 3)
  const declined = await on.decide(carla, three, { decision: 'DECLINE', reason: 'falta o logo' })
  assert.equal(declined.statusCode, 200, declined.body)
  assert.equal((await on.publish(ana, 3)).statusCode, 200)
  assert.equal(await migrated(), null)
})
