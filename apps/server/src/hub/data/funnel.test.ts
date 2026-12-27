import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ActAnswer, Catalog } from '@conexus/contracts'
import { LANCAR, ORDER, placedAnswer } from '../../modules/connectors/test-write.ts'
import { turnWorld } from './test-turn.ts'

test('agir pelo contrato passa pelo funil e envia a ação', async (t) => {
  const on = await turnWorld(t)
  const data = on.bound(on.anaTurn)
  const asked = { connection: on.matriz, operation: LANCAR, input: ORDER }
  assert.deepEqual(await data.act(asked), {
    kind: 'OK',
    value: { codigoPedido: 98001 },
    returned: placedAnswer(98001),
  })
  assert.equal(on.fake.orders().length, 1)
})

test('agir fora do papel é recusado sem envio', async (t) => {
  const on = await turnWorld(t)
  await on.hub.test.asOwner(
    "update auth.member set role = 'developer' where company_id = $1 and user_id = $2",
    [on.companyId, on.carla.id],
  )
  const carla = on.scopeOf(on.carla.id)
  const described = Catalog.parse(await on.bound(undefined, carla).describe())
  const offered = described.systems.flatMap(({ actions }) => actions)
  assert.ok(
    offered.every(({ operation }) => operation !== LANCAR),
    'the act is not offered',
  )
  const turn = on.bindingOf(carla.personId, 'developer')
  const asked = { connection: on.matriz, operation: LANCAR, input: ORDER }
  assert.deepEqual(await on.bound(turn, carla).act(asked), { kind: 'NOT_IN_CATALOG' })
  assert.equal(on.fake.orders().length, 0)
})

test('a resposta do funil passa no esquema do contrato', async (t) => {
  const on = await turnWorld(t)
  on.mode.cut = true
  const data = on.bound(on.anaTurn)
  const asked = { connection: on.matriz, operation: LANCAR, input: ORDER }
  const uncertain = ActAnswer.parse(await data.act(asked))
  assert.equal(uncertain.kind, 'WRITE_UNCERTAIN', JSON.stringify(uncertain))
})
