import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProviderAnswer, ProviderRequest } from '@conexus/connector-sdk'
import { z } from 'zod'
import { logoutRequest, parseExact, readToken, tokenRequest, toRequest } from '../index.ts'
import { sankhya } from './definition.ts'
import { sankhyaFake } from './fake.ts'
import { EXACT_NOTE } from './fake-sales.ts'
import { MISSING_DATE_AND_HOUR, UNKNOWN_PRODUCT } from './refusals.ts'

const GATEWAY = '/gateway/v1/mge/service.sbr'
const COUNT = { sql: 'SELECT COUNT(*) AS N FROM TSIEMP' }

async function send(request: Request): Promise<ProviderAnswer> {
  const response = await globalThis.fetch(request)
  const text = await response.text()
  return {
    status: response.status,
    body: text === '' ? undefined : z.unknown().parse(JSON.parse(text)),
  }
}

function door(requestBody: Readonly<{ sql: string }>): ProviderRequest {
  const serviceName = 'DbExplorerSP.executeQuery'
  return {
    method: 'POST',
    path: GATEWAY,
    query: { serviceName, outputType: 'json' },
    body: { serviceName, requestBody },
  }
}

function query(token: string, origin: string): Promise<ProviderAnswer> {
  return send(toRequest(sankhya, door(COUNT), token, origin))
}

function empresas(token: string, origin: string): Promise<ProviderAnswer> {
  const request: ProviderRequest = {
    method: 'GET',
    path: '/v1/empresas',
    query: { page: '0' },
    body: undefined,
  }
  return send(toRequest(sankhya, request, token, origin))
}

async function withToken(
  use: (origin: string, token: string, fake: ReturnType<typeof sankhyaFake>) => Promise<void>,
) {
  const fake = sankhyaFake()
  const server = await fake.serve()
  try {
    const login = readToken(
      sankhya.auth,
      await send(
        toRequest(sankhya, tokenRequest(sankhya.auth, fake.credential), null, server.origin),
      ),
    )
    assert.equal(login.kind, 'OK')
    if (login.kind === 'OK') await use(server.origin, login.accessToken, fake)
  } finally {
    await server.close()
  }
}

test('um segundo pedido no mesmo token em curso recebe o envelope "4"; no REST, 409', async () => {
  await withToken(async (origin, token) => {
    const [first, second] = await Promise.all([query(token, origin), query(token, origin)])
    const statuses = z.object({ status: z.string() })
    assert.deepEqual([first, second].map((a) => statuses.parse(a.body).status).sort(), ['1', '4'])
    const rest = await Promise.all([empresas(token, origin), empresas(token, origin)])
    assert.deepEqual(rest.map((a) => a.status).sort(), [200, 409])
  })
})

test('o logout encerra o token, conta, a leitura depois pede outro, e o token vencido não sai mais', async () => {
  const declared = logoutRequest(sankhya.auth)
  const [ready] = sankhya.operations
  assert.ok(declared && ready)
  const logout: ProviderRequest = declared
  await withToken(async (origin, token, fake) => {
    function end(bearer: string) {
      return send(toRequest(sankhya, logout, bearer, origin))
    }
    assert.partialDeepStrictEqual((await end(token)).body, { status: '1' })
    const after = await empresas(token, origin)
    assert.deepEqual(after, {
      status: 401,
      body: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
    })
    assert.equal(ready.answer(after).kind, 'TOKEN_EXPIRED', 'a read after the logout renews')
    assert.partialDeepStrictEqual((await end(token)).body, { status: '1' })
    assert.equal(fake.logouts(), 2)
    fake.expireTokens()
    assert.equal((await end(token)).status, 200, 'an ended token stays ended')
    const second = readToken(
      sankhya.auth,
      await send(toRequest(sankhya, tokenRequest(sankhya.auth, fake.credential), null, origin)),
    )
    assert.ok(second.kind === 'OK')
    fake.expireTokens()
    assert.equal((await end(second.accessToken)).status, 403, 'an expired token cannot log out')
    assert.equal(fake.logouts(), 3)
  })
})

test('os interruptores: recusa, token vencido, fora do esquema, acima de 2 MiB, redirecionamento', async () => {
  const [ready] = sankhya.operations
  assert.ok(ready)
  await withToken(async (origin, token, fake) => {
    fake.switches.refuse.add('empresas')
    assert.partialDeepStrictEqual(ready.answer(await empresas(token, origin)), {
      kind: 'REFUSED',
    })
    fake.switches.refuse.clear()
    fake.switches.malformed = true
    assert.partialDeepStrictEqual(ready.answer(await empresas(token, origin)), {
      kind: 'UNREADABLE',
    })
    fake.switches.malformed = false
    fake.switches.oversize = true
    const oversize = await empresas(token, origin)
    assert.ok(JSON.stringify(oversize.body).length > 2 * 1024 * 1024)
    assert.equal(ready.answer(oversize).kind, 'OK')
    fake.switches.oversize = false
    fake.switches.expireToken = true
    assert.partialDeepStrictEqual(ready.answer(await empresas(token, origin)), {
      kind: 'TOKEN_EXPIRED',
    })
    fake.switches.expireToken = false
    fake.switches.redirect = true
    await assert.rejects(empresas(token, origin))
    const refused = toRequest(sankhya, door(COUNT), token, origin)
    const followed = await send(new Request(refused, { redirect: 'follow' }))
    assert.equal(z.object({ status: z.string() }).parse(followed.body).status, '1')
    fake.switches.redirect = false
    assert.equal((await empresas(token, origin)).status, 200)
  })
})

test('os seis 403 que a documentação descreve vêm em mensagem.codigo, e as outras rotas com o code', async () => {
  const clientes = sankhya.operations.find((candidate) => candidate.id === 'clientes')
  const pedidos = sankhya.operations.find((candidate) => candidate.id === 'pedidos')
  assert.ok(clientes && pedidos)
  await withToken(async (origin, token, fake) => {
    function read(path: ProviderRequest['path'], query: Record<string, string>) {
      return send(
        toRequest(sankhya, { method: 'GET', path, query, body: undefined }, token, origin),
      )
    }
    fake.switches.expireToken = true
    const expired = await read('/v1/parceiros/clientes', { page: '0' })
    assert.deepEqual(expired.body, {
      mensagem: { codigo: 'GTW3403', descricao: 'Bearer Token inválido ou expirado' },
    })
    assert.partialDeepStrictEqual(clientes.answer(expired), { kind: 'TOKEN_EXPIRED' })
    const bare = await read('/v1/vendas/pedidos', { codigoEmpresa: '1', page: '0' })
    assert.deepEqual(bare.body, { code: 'GTW3403', message: 'Bearer Token inválido ou expirado' })
    assert.partialDeepStrictEqual(pedidos.answer(bare), { kind: 'TOKEN_EXPIRED' })
    fake.switches.expireToken = false
    fake.switches.refuse.add('clientes')
    const refused = await read('/v1/parceiros/clientes', { page: '0' })
    assert.deepEqual(refused.body, {
      mensagem: { codigo: 'NO_ACCESS', descricao: 'Sem permissão' },
    })
    assert.partialDeepStrictEqual(clientes.answer(refused), { kind: 'REFUSED' })
  })
})

test('a chave errada dá 401, e o servidor fechado recusa a conexão', async () => {
  const fake = sankhyaFake()
  const server = await fake.serve()
  const wrong = tokenRequest(sankhya.auth, { ...fake.credential, xToken: 'wrong' })
  assert.equal((await send(toRequest(sankhya, wrong, null, server.origin))).status, 401)
  await server.close()
  await assert.rejects(send(toRequest(sankhya, wrong, null, server.origin)))
})

test('o token vence como o Sankhya dá: o expires_in é o que o dublê configura', async () => {
  const fake = sankhyaFake()
  fake.switches.expiresInSeconds = 42
  const answer = await fake.handle(
    toRequest(sankhya, tokenRequest(sankhya.auth, fake.credential), null),
  )
  assert.deepEqual(readToken(sankhya.auth, { status: answer.status, body: await answer.json() }), {
    kind: 'OK',
    accessToken: 'fake-token-1',
    expiresInSeconds: 42,
  })
  assert.equal(fake.logins(), 1)
})

function add(token: string, origin: string, body: unknown): Promise<ProviderAnswer> {
  const request: ProviderRequest = { method: 'POST', path: '/v1/vendas/pedidos', query: {}, body }
  return send(toRequest(sankhya, request, token, origin))
}

const ITEM = {
  sequencia: 1,
  codigoProduto: 11,
  quantidade: 2,
  valorUnitario: 10,
  codigoLocalEstoque: 1,
  controle: '',
}
const PEDIDO = {
  notaModelo: 12,
  codigoCliente: 1,
  data: '09/11/2026',
  hora: '10:00',
  itens: [ITEM],
}

test('o dublê guarda o pedido a confirmar com a observação, e cada chamada é outro pedido', async () => {
  await withToken(async (origin, token, fake) => {
    const first = await add(token, origin, { ...PEDIDO, observacao: 'Conexus abc12345' })
    assert.deepEqual(first, {
      status: 200,
      body: {
        codigo: 1,
        tipo: 'SUCESSO',
        mensagem: 'Pedido Incluído/Atualizado/Cancelado com sucesso.',
        retorno: { codigoPedido: 98001 },
      },
    })
    await add(token, origin, PEDIDO)
    assert.deepEqual(
      fake
        .orders()
        .map(({ codigoPedido, estado, observacao }) => [codigoPedido, estado, observacao]),
      [
        [98001, 'A_CONFIRMAR', 'Conexus abc12345'],
        [98002, 'A_CONFIRMAR', ''],
      ],
    )
  })
})

test('o dublê perde a resposta depois de gravar ou antes de gravar, e o mesmo 504 não diz qual', async () => {
  await withToken(async (origin, token, fake) => {
    fake.orderSwitches.lostAfterStore = true
    const after = await add(token, origin, PEDIDO)
    fake.orderSwitches.lostAfterStore = false
    fake.orderSwitches.lostBeforeStore = true
    const before = await add(token, origin, PEDIDO)
    assert.deepEqual([after.status, before.status], [504, 504])
    assert.deepEqual(after.body, before.body)
    assert.partialDeepStrictEqual(after.body, { code: 'GTW3503' })
    assert.equal(fake.orders().length, 1)
  })
})

test('o dublê recusa o pedido sem data e hora com a recusa gravada, como ela está, e não guarda nada', async () => {
  await withToken(async (origin, token, fake) => {
    const { data, hora, ...bare } = PEDIDO
    assert.deepEqual([data, hora], ['09/11/2026', '10:00'])
    const refused = await add(token, origin, bare)
    assert.deepEqual(refused, {
      status: MISSING_DATE_AND_HOUR.status,
      body: MISSING_DATE_AND_HOUR.body,
    })
    assert.deepEqual(refused.body, {
      statusCode: 400,
      error: {
        code: 'BAD_REQUEST',
        message: 'Ocorreu algum erro inesperado!',
        details:
          'Campos não informados no : [data, hora] - Consulte o server.log para maiores informações!',
      },
    })
    assert.equal(fake.orders().length, 0)
  })
})

test('o dublê recusa o produto que não existe com a recusa gravada, como ela está, e o cliente que não existe com 200 e [CORE_E…]', async () => {
  await withToken(async (origin, token, fake) => {
    const product = await add(token, origin, {
      ...PEDIDO,
      itens: [{ ...ITEM, codigoProduto: 999 }],
    })
    assert.deepEqual(product, { status: UNKNOWN_PRODUCT.status, body: UNKNOWN_PRODUCT.body })
    const client = await add(token, origin, { ...PEDIDO, codigoCliente: 99 })
    assert.equal(client.status, 200)
    assert.match(z.object({ mensagem: z.string() }).parse(client.body).mensagem, /\[CORE_E\d+\]/)
    assert.equal(fake.orders().length, 0)
    fake.switches.refuse.add('lancarPedido')
    assert.equal((await add(token, origin, PEDIDO)).status, 403)
    assert.equal(fake.orders().length, 0)
  })
})

test('uma consulta que o dublê não lê, como uma data em outra forma, volta com erro no formato do Oracle em vez de derrubar o servidor', async () => {
  await withToken(async (origin, token) => {
    const sql = "SELECT NUNOTA FROM TGFCAB WHERE DTNEG >= TO_DATE('01/09/2026', 'DD/MM/YYYY')"
    const answered = await send(toRequest(sankhya, door({ sql }), token, origin))
    assert.equal(answered.status, 200)
    const body = z.object({ status: z.string(), statusMessage: z.string() }).parse(answered.body)
    assert.equal(body.status, '0')
    assert.match(body.statusMessage, /^ORA-\d{5}: /)
  })
})

test('o valor de 19 dígitos: o dublê guarda VLRNOTA como texto e o responde como número JSON, que só o leitor exato lê inteiro', async () => {
  await withToken(async (origin, token) => {
    const sql = `SELECT VLRNOTA FROM TGFCAB WHERE DTNEG = '${EXACT_NOTE.dtneg}'`
    const request = toRequest(sankhya, door({ sql }), token, origin)
    const text = await (await globalThis.fetch(request)).text()
    assert.ok(text.includes(`[[${EXACT_NOTE.vlrnota}]]`), 'a JSON number, every digit')
    const rows = z.object({ responseBody: z.object({ rows: z.array(z.array(z.unknown())) }) })
    assert.deepEqual(rows.parse(parseExact(text)).responseBody.rows, [[EXACT_NOTE.vlrnota]])
    assert.notEqual(
      String(rows.parse(JSON.parse(text)).responseBody.rows[0]?.[0]),
      EXACT_NOTE.vlrnota,
    )
  })
})
