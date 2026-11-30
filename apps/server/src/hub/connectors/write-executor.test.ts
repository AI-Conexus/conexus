import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writing } from './test-write.ts'

/** One write whose answer the provider's door is scripted to give. */
async function scripted(t: Parameters<typeof writing>[0], order: () => Promise<Response>) {
  const on = await writing(t, { order })
  const first = await on.ask(on.byAna())
  return { on, first }
}

test('uma conexão que nunca se fez não enviou nada: a falha vai ao modelo, tentada uma vez', async (t) => {
  const { on, first } = await scripted(t, () =>
    Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })),
  )
  assert.deepEqual(first, { kind: 'UNREACHABLE' })
  assert.equal(on.mode.posts, 1)
})

test('o corte depois de sair, o 5xx e o GTW3503 dão WRITE_UNCERTAIN com o que voltou, enviados uma vez', async (t) => {
  const timeout = { code: 'GTW3503', message: 'tempo' }
  const answers = [
    {
      order: () =>
        Promise.reject(new TypeError('terminated', { cause: { code: 'UND_ERR_SOCKET' } })),
      returned: null,
    },
    {
      order: () => Promise.resolve(Response.json({ code: 'X' }, { status: 502 })),
      returned: { status: 502, body: { code: 'X' } },
    },
    {
      order: () => Promise.resolve(Response.json(timeout, { status: 504 })),
      returned: { status: 504, body: timeout },
    },
    // The gateway's own code decides, whatever the status it travels under.
    {
      order: () => Promise.resolve(Response.json(timeout, { status: 408 })),
      returned: { status: 408, body: timeout },
    },
  ]
  for (const { order, returned } of answers) {
    const { on, first } = await scripted(t, order)
    assert.deepEqual(first, { kind: 'WRITE_UNCERTAIN', returned })
    assert.equal(on.mode.posts, 1)
  }
})

test('um 429 não espera nem repete, e um 2xx que não lê deixa a sorte do pedido desconhecida', async (t) => {
  const busy = await scripted(t, () =>
    Promise.resolve(Response.json({ code: 'X' }, { status: 429, headers: { 'retry-after': '0' } })),
  )
  assert.equal(busy.first.kind, 'BUSY')
  assert.equal(busy.on.mode.posts, 1)
  const odd = await scripted(t, () =>
    Promise.resolve(Response.json({ mensagem: 'ok', retorno: { codigoPedido: 'x' } })),
  )
  assert.equal(odd.first.kind, 'WRITE_UNCERTAIN')
  assert.equal(odd.on.mode.posts, 1)
})
