import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { ConnectionId, OperationId } from '@conexus/contracts'
import { TurnKey } from './public.ts'
import { ORDER, placedAnswer, writing } from './test-write.ts'

test('o pedido sai: de uma versão e de uma pessoa num rascunho, como veio, com o código no log, sem os campos', async (t) => {
  const on = await writing(t)
  assert.deepEqual(await on.ask(on.byAna({ input: { ...ORDER, observacao: 'urgente' } })), {
    kind: 'OK',
    value: { codigoPedido: 98001 },
    returned: placedAnswer(98001),
  })
  assert.deepEqual(await on.ask(on.byVersion()), {
    kind: 'OK',
    value: { codigoPedido: 98002 },
    returned: placedAnswer(98002),
  })
  const stored = on.fake.orders()
  assert.deepEqual(
    stored.map(({ estado, observacao }) => [estado, observacao]),
    [
      ['A_CONFIRMAR', 'urgente'],
      ['A_CONFIRMAR', ''],
    ],
  )
  const sent = on.lines('CONNECTOR_WRITE_SENT')
  assert.equal(sent.length, 2)
  assert.equal(sent[0]?.fields.writtenId, 98001)
  assert.equal(sent[0]?.fields.personId, on.ana.id)
  assert.equal(sent[1]?.fields.agentId, on.agentId)
  assert.equal(sent[1]?.fields.versionNumber, 1)
  assert.equal(sent[1]?.fields.connectionId, on.matriz)
  assert.equal(sent[1]?.fields.operation, 'lancarPedido')
  assert.ok(!JSON.stringify(sent).includes('codigoCliente'))
})

test('a escrita recusada: sem a operação no papel, sem a liberação, sem a escolha, uma leitura ou uma entrada inválida, o dublê não recebe nada', async (t) => {
  const on = await writing(t)
  await on.hub.test.asOwner(
    "update auth.member set role = 'developer' where company_id = $1 and user_id = $2",
    [on.companyId, on.carla.id],
  )
  const refusedRole = await on.ask(on.byCarla())
  assert.deepEqual(refusedRole, { kind: 'NOT_IN_ROLE' })
  const loose = ConnectionId.parse(await on.connect('Filial', false))
  assert.deepEqual(
    await on.ask(on.byAna({ connectionId: loose, scope: on.scopeOf(on.ana.id, [loose]) })),
    { kind: 'NOT_GRANTED' },
  )
  assert.deepEqual(await on.ask(on.byAna({ scope: on.scopeOf(on.ana.id, []) })), {
    kind: 'NOT_GRANTED',
  })
  await assert.rejects(on.ask(on.byAna({ operation: OperationId.parse('empresas') })), {
    code: 'REQUEST_MALFORMED',
  })
  const invalid = await on.ask(on.byAna({ input: { ...ORDER, codigoCliente: 'um' } }))
  assert.equal(invalid.kind, 'REFUSED')
  const tooLong = await on.ask(on.byAna({ input: { ...ORDER, observacao: 'x'.repeat(151) } }))
  assert.equal(tooLong.kind, 'REFUSED')
  assert.match(String(Object(Object(tooLong).native).message), /^observacao: /)
  assert.equal(on.mode.posts, 0)
  assert.equal(on.fake.orders().length, 0)
  const refused = on.lines('CONNECTOR_WRITE_REFUSED')
  assert.equal(refused[0]?.fields.role, 'developer')
  assert.ok(!JSON.stringify(refused).includes('codigoCliente'))
})

test('o token vencido numa escrita não marca a ligação; o login recusado marca', async (t) => {
  const on = await writing(t)
  await on.hub.test.asOwner("update connectors.connection set state = 'ACTIVE'")
  function state() {
    return on.hub.test.asOwner('select state from connectors.connection where id = $1', [on.matriz])
  }
  assert.equal((await on.ask(on.byAna())).kind, 'OK')
  on.fake.switches.keyRevoked = true
  assert.equal((await on.ask(on.byAna())).kind, 'TOKEN_EXPIRED')
  assert.deepEqual(await state(), [{ state: 'ACTIVE' }])
  assert.equal((await on.ask(on.byAna())).kind, 'AUTH_REFUSED')
  assert.deepEqual(await state(), [{ state: 'NEEDS_REAUTH' }])
})

test('o papel se lê de novo a cada escrita: tirar a pessoa do papel faz a próxima recusar', async (t) => {
  const on = await writing(t)
  assert.equal((await on.ask(on.byAna())).kind, 'OK')
  await on.hub.test.asOwner(
    "update auth.member set role = 'developer' where company_id = $1 and user_id = $2",
    [on.companyId, on.ana.id],
  )
  assert.deepEqual(await on.ask(on.byAna()), { kind: 'NOT_IN_ROLE' })
  assert.equal(on.mode.posts, 1)
})

test('uma escrita conta nas chamadas da resposta, como uma leitura', async (t) => {
  const on = await writing(t)
  const turn = TurnKey.parse(randomUUID())
  let spent = 0
  for (let n = 0; n < 51; n += 1) {
    const answered = await on.ask(on.byAna({ turn, input: { ...ORDER, codigoCliente: 999 } }))
    if (answered.kind === 'CALLS_SPENT') spent += 1
  }
  assert.equal(spent, 1)
})

const UNKNOWN_PRODUCT = {
  ...ORDER,
  itens: [{ codigoProduto: 999, quantidade: 1, valorUnitario: 10 }],
}
const RECORDED_BODY = {
  statusCode: 400,
  error: {
    code: 'BAD_REQUEST',
    message: 'Ocorreu algum erro inesperado!',
    details: 'O produto [999] enviado não existe.',
  },
}

test('a recusa inteira: o Written traz native.body igual ao corpo gravado', async (t) => {
  const on = await writing(t)
  assert.deepEqual(await on.ask(on.byAna({ input: UNKNOWN_PRODUCT })), {
    kind: 'REFUSED',
    native: {
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Ocorreu algum erro inesperado! O produto [999] enviado não existe.',
      body: RECORDED_BODY,
    },
  })
})

test('a recusa inteira: um corpo acima do teto do executor não prova recusa: WRITE_UNCERTAIN com o status, sem corpo', async (t) => {
  const on = await writing(t, {
    order: async () => new Response('x'.repeat(2 * 1024 * 1024 + 1), { status: 400 }),
  })
  assert.deepEqual(await on.ask(on.byAna()), {
    kind: 'WRITE_UNCERTAIN',
    returned: { status: 400, body: null },
  })
})
