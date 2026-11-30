import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placedAnswer, writing } from './test-write.ts'

const SUCESSO = 'Pedido Incluído/Atualizado/Cancelado com sucesso.'

test('o que voltou: um sucesso traz a resposta inteira', async (t) => {
  const on = await writing(t)
  assert.deepEqual(await on.ask(on.byAna()), {
    kind: 'OK',
    value: { codigoPedido: 98001 },
    returned: placedAnswer(98001),
  })
})

test('o que voltou: um 2xx com o número noutra chave, ou de sucesso sem retorno, é incerto com a resposta inteira', async (t) => {
  let body: object = { codigo: 1, tipo: 'SUCESSO', mensagem: SUCESSO, retorno: { numero: 98115 } }
  const on = await writing(t, { order: async () => Response.json(body) })
  assert.deepEqual(await on.ask(on.byAna()), {
    kind: 'WRITE_UNCERTAIN',
    returned: { status: 200, body },
  })
  body = { codigo: 1, tipo: 'SUCESSO', mensagem: SUCESSO }
  assert.deepEqual(await on.ask(on.byAna()), {
    kind: 'WRITE_UNCERTAIN',
    returned: { status: 200, body },
  })
  assert.equal(on.mode.posts, 2)
})

test('o que voltou: um 2xx em texto chega como texto, e o token que ele ecoa ou o de um JSON ecoado é trocado', async (t) => {
  let text = true
  const on = await writing(t, {
    order: async (request) => {
      const echo = request.headers.get('authorization') ?? ''
      return text ? new Response(`<html>ok ${echo}</html>`) : Response.json({ echo })
    },
  })
  const html = await on.ask(on.byAna())
  assert.equal(html.kind, 'WRITE_UNCERTAIN')
  assert.deepEqual(Object(html).returned, {
    status: 200,
    body: '<html>ok Bearer [redacted]</html>',
  })
  text = false
  const json = await on.ask(on.byAna())
  assert.deepEqual(Object(json).returned, { status: 200, body: { echo: 'Bearer [redacted]' } })
})

test('o que voltou: o 504 depois de enviar traz o que o gateway disse, e o corte, nada', async (t) => {
  const on = await writing(t)
  on.fake.orderSwitches.lostAfterStore = true
  const timeout = await on.ask(on.byAna())
  assert.deepEqual(Object(timeout).returned, {
    status: 504,
    body: { code: 'GTW3503', message: 'Tempo limite do gateway esgotado' },
  })
  on.fake.orderSwitches.lostAfterStore = false
  on.mode.cut = true
  assert.deepEqual(await on.ask(on.byAna()), { kind: 'WRITE_UNCERTAIN', returned: null })
})

test('o que voltou: um 4xx que o kit não lê não prova recusa: incerto, com a resposta', async (t) => {
  const body = { message: 'Method Not Allowed' }
  const on = await writing(t, { order: async () => Response.json(body, { status: 405 }) })
  assert.deepEqual(await on.ask(on.byAna()), {
    kind: 'WRITE_UNCERTAIN',
    returned: { status: 405, body },
  })
})
