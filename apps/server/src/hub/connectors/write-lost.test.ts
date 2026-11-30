import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ORDER, writing } from './test-write.ts'

test('a resposta perdida: perdida depois de gravar ou antes, e um corte, dão WRITE_UNCERTAIN, enviados uma vez', async (t) => {
  const on = await writing(t)
  on.fake.orderSwitches.lostAfterStore = true
  const timeout = { code: 'GTW3503', message: 'Tempo limite do gateway esgotado' }
  assert.deepEqual(await on.ask(on.byAna()), {
    kind: 'WRITE_UNCERTAIN',
    returned: { status: 504, body: timeout },
  })
  assert.equal(on.mode.posts, 1)
  assert.equal(on.fake.orders().length, 1)
  on.fake.orderSwitches.lostAfterStore = false
  on.fake.orderSwitches.lostBeforeStore = true
  assert.equal((await on.ask(on.byAna())).kind, 'WRITE_UNCERTAIN')
  assert.equal(on.mode.posts, 2)
  assert.equal(on.fake.orders().length, 1)
  on.fake.orderSwitches.lostBeforeStore = false
  on.mode.cut = true
  assert.equal((await on.ask(on.byAna())).kind, 'WRITE_UNCERTAIN')
  assert.equal(on.mode.posts, 3)
  assert.equal(on.fake.orders().length, 2)
  assert.equal(on.lines('CONNECTOR_WRITE_UNCERTAIN').length, 3)
})

test('depois de uma escrita sem resposta, a mesma pedida de novo é enviada: o Hub não a segura', async (t) => {
  const on = await writing(t)
  on.mode.cut = true
  const asked = on.byAna()
  assert.equal((await on.ask(asked)).kind, 'WRITE_UNCERTAIN')
  assert.equal(on.mode.posts, 1)
  on.mode.cut = false
  assert.equal((await on.ask(asked)).kind, 'OK')
  assert.equal(on.mode.posts, 2)
  assert.equal(on.fake.orders().length, 2)
})

test('o pedido recusado: o produto que não existe e o cliente que não existe voltam REFUSED ao modelo, e nada fica como enviado com sucesso', async (t) => {
  const on = await writing(t)
  const noProduct = await on.ask(
    on.byAna({
      input: { ...ORDER, itens: [{ codigoProduto: 99999999, quantidade: 1, valorUnitario: 10 }] },
    }),
  )
  assert.equal(noProduct.kind, 'REFUSED')
  const noClient = await on.ask(on.byAna({ input: { ...ORDER, codigoCliente: 999 } }))
  assert.equal(noClient.kind, 'REFUSED')
  assert.equal(on.fake.orders().length, 0)
  assert.equal(on.lines('CONNECTOR_WRITE_SENT').length, 0)
  assert.equal((await on.ask(on.byAna())).kind, 'OK')
})

test('o token vencido do gateway volta ao modelo sem repetir, e a próxima chamada entra de novo', async (t) => {
  const on = await writing(t)
  on.fake.switches.expireToken = true
  const expired = await on.ask(on.byAna())
  assert.equal(expired.kind, 'TOKEN_EXPIRED')
  assert.equal(on.mode.posts, 1)
  on.fake.switches.expireToken = false
  const before = on.fake.logins()
  assert.equal((await on.ask(on.byAna())).kind, 'OK')
  assert.equal(on.fake.logins(), before + 1)
})
