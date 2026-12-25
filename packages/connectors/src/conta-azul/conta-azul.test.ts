import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  authorizeUrl,
  codeRequest,
  parseJson,
  readGrant,
  refreshRequest,
  requestOf,
  revokeRequest,
  toRequest,
} from '@conexus/connector-sdk'
import { runConformance, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { contaAzul } from './definition.ts'
import type { ContaAzulFake } from './fake.ts'
import { contaAzulFake } from './fake.ts'
import { pessoas, produtos } from './operations/cadastros.ts'
import { contasAReceber } from './operations/financeiro.ts'
import { vendas } from './operations/vendas.ts'
import { recording } from './recordings.ts'

runConformance(contaAzul, contaAzulFake())

const AT = new Date('2026-12-19T12:00:00Z')
const auth = contaAzul.auth.kind === 'oauth2_code' ? contaAzul.auth : assert.fail('OAuth')

async function answerOf(fake: ContaAzulFake, request: Request) {
  const response = await fake.handle(request)
  const text = await response.text()
  return { status: response.status, body: text === '' ? undefined : parseJson(text, 'EXACT') }
}

/** The person's trip through the double's page, then the exchange: the keys the connection keeps. */
async function signedIn(fake: ContaAzulFake) {
  const page = authorizeUrl(
    auth,
    { clientId: fake.app.clientId, redirectUri: fake.redirectUri, state: 's', challenge: 'c' },
    contaAzul.origin,
  )
  const back = new URL((await fake.handle(new Request(page))).headers.get('location') ?? '')
  const code = back.searchParams.get('code') ?? ''
  const exchange = codeRequest(auth, fake.app, {
    code,
    redirectUri: fake.redirectUri,
    verifier: 'v',
  })
  const granted = readGrant(auth, await answerOf(fake, toRequest(contaAzul, exchange, null)))
  assert.equal(granted.kind, 'OK')
  return granted.kind === 'OK' ? granted : assert.fail()
}

describe('o login da Conta Azul', () => {
  it('vai ao endereço declarado com response_type, client_id, redirect_uri, state e o escopo fixo, sem PKCE', () => {
    const url = authorizeUrl(auth, {
      clientId: 'app',
      redirectUri: 'https://hub.exemplo.test/integrations/return',
      state: 'empresa.entrada',
      challenge: 'nao-vai',
    })
    assert.equal(`${url.origin}${url.pathname}`, 'https://api-v2.contaazul.com/oauth/authorize')
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      scope: 'openid profile aws.cognito.signin.user.admin',
      response_type: 'code',
      client_id: 'app',
      redirect_uri: 'https://hub.exemplo.test/integrations/return',
      state: 'empresa.entrada',
    })
  })

  it('troca e renova com o segredo só em Authorization: Basic', async () => {
    const fake = contaAzulFake()
    const granted = await signedIn(fake)
    const renewal = toRequest(
      contaAzul,
      refreshRequest(auth, fake.app, granted.refreshToken ?? ''),
      null,
    )
    assert.equal(new URL(renewal.url).href, 'https://api-v2.contaazul.com/oauth/token')
    assert.match(renewal.headers.get('authorization') ?? '', /^Basic /)
    assert.ok(!(await renewal.clone().text()).includes(fake.app.clientSecret))
    assert.equal(readGrant(auth, await answerOf(fake, renewal)).kind, 'OK')
  })

  it('a chave de renovação vale uma vez: a usada de novo é recusada, e a nova renova', async () => {
    const fake = contaAzulFake()
    const first = await signedIn(fake)
    function renew(key: string) {
      return toRequest(contaAzul, refreshRequest(auth, fake.app, key), null)
    }
    const second = readGrant(auth, await answerOf(fake, renew(first.refreshToken ?? '')))
    assert.equal(second.kind, 'OK')
    const spent = readGrant(auth, await answerOf(fake, renew(first.refreshToken ?? '')))
    assert.equal(spent.kind, 'GRANT_REFUSED')
    const next = second.kind === 'OK' ? (second.refreshToken ?? '') : ''
    assert.equal(readGrant(auth, await answerOf(fake, renew(next))).kind, 'OK')
  })

  it('uma empresa que revogou o acesso pede para conectar de novo', async () => {
    const fake = contaAzulFake()
    const granted = await signedIn(fake)
    fake.switches.revoked = true
    const answer = await answerOf(
      fake,
      toRequest(contaAzul, refreshRequest(auth, fake.app, granted.refreshToken ?? ''), null),
    )
    const read = readGrant(auth, answer)
    assert.equal(read.kind, 'GRANT_REFUSED')
    assert.equal(read.kind === 'GRANT_REFUSED' && read.native.code, 'invalid_grant')
  })
})

describe('a ligação', () => {
  it('desligar chama DELETE /oauth/connections/{id_empresa} com a chave da ligação', async () => {
    const fake = contaAzulFake()
    const granted = await signedIn(fake)
    const request = revokeRequest(auth, { accountRef: '100001', clientId: fake.app.clientId })
    assert.deepEqual(request, {
      method: 'DELETE',
      path: '/oauth/connections/100001',
      query: {},
      body: undefined,
    })
    const sent =
      request === null ? assert.fail() : toRequest(contaAzul, request, granted.accessToken)
    assert.equal((await fake.handle(sent)).status, 204)
    assert.deepEqual(fake.revokedAccounts(), ['100001'])
  })

  it('a conta é a empresa conectada, pelo id_empresa', () => {
    const account = contaAzul.account.kind === 'reported' ? contaAzul.account : assert.fail()
    assert.deepEqual(account.who.answer.parse(recording('conta').body), {
      ref: '100001',
      label: 'Empresa Inventada',
    })
  })
})

describe('as leituras', () => {
  it('mandam os filtros de alteração na hora de São Paulo, sem fuso', () => {
    const request = requestOf(
      vendas,
      { data_alteracao_de: '2026-01-15T13:30:00Z', data_alteracao_ate: '2026-01-16T02:00:00Z' },
      { ref: null },
      AT,
    )
    assert.deepEqual(request.query, {
      data_alteracao_de: '2026-01-15T10:30:00',
      data_alteracao_ate: '2026-01-15T23:00:00',
    })
  })

  it('as parcelas mandam o intervalo de alteração na hora de São Paulo, sem fuso', () => {
    const request = requestOf(
      contasAReceber,
      { data_alteracao_de: '2026-01-15T13:30:00Z', data_alteracao_ate: '2026-01-16T02:00:00Z' },
      { ref: null },
      AT,
    )
    assert.deepEqual(request.query, {
      data_alteracao_de: '2026-01-15T10:30:00',
      data_alteracao_ate: '2026-01-15T23:00:00',
    })
  })

  it('trazem cada data com hora na hora de São Paulo, com o seu fuso', () => {
    const read = pessoas.answer(recording('pessoas'))
    assert.equal(read.kind, 'OK')
    const [first] = read.kind === 'OK' ? read.value.linhas : []
    assert.equal(first?.data_alteracao, '2026-01-01T08:30:00-03:00')
    assert.equal(first?.data_criacao, '2025-12-01T08:00:00-03:00')
  })

  it('as contas a receber pedem um intervalo inteiro de até 365 dias', () => {
    function asked(input: object) {
      return () => requestOf(contasAReceber, input, { ref: null }, AT)
    }
    assert.throws(asked({}))
    assert.throws(asked({ data_vencimento_de: '2026-01-01' }))
    assert.throws(asked({ data_vencimento_de: '2025-01-01', data_vencimento_ate: '2026-01-02' }))
    assert.throws(asked({ data_vencimento_de: '2026-02-01', data_vencimento_ate: '2026-01-01' }))
    assert.doesNotThrow(
      asked({ data_vencimento_de: '2025-01-02', data_vencimento_ate: '2026-01-02' }),
    )
  })

  it('um 429 espera o Retry-After, e um 403 é a recusa daquele módulo', () => {
    const busy = pessoas.answer({ ...recording('recusa-limite'), retryAfterMs: 60_000 })
    assert.deepEqual(busy.kind === 'BUSY' && [busy.waitMs, busy.native.code], [
      60_000,
      'too_many_requests',
    ])
    const denied = pessoas.answer({ status: 403, body: { error: 'Sem permissão.' } })
    assert.equal(denied.kind, 'REFUSED')
    assert.equal(denied.kind === 'REFUSED' && denied.native.message, 'Sem permissão.')
  })

  it('um 500 diz a mensagem da rota', () => {
    const failed = vendas.answer(recording('recusa-interna'))
    assert.equal(failed.kind, 'UNREADABLE')
    assert.equal(
      failed.kind === 'UNREADABLE' && failed.native.message,
      'Erro interno. Tente novamente em instantes.',
    )
  })
})

describe('as tabelas', () => {
  it('são as seis que o kit copia hoje, cada uma lida inteira, com rótulo e descrição em pt-BR e en', () => {
    const declared = contaAzul.tables?.declared ?? []
    assert.deepEqual(
      declared.map(({ name, mode }) => [name, mode.kind]),
      [
        ['servicos', 'FULL'],
        ['vendas', 'FULL'],
        ['contas_financeiras', 'FULL'],
        ['categorias', 'FULL'],
        ['centros_de_custo', 'FULL'],
        ['dre', 'FULL'],
      ],
    )
    for (const { label, description } of declared)
      for (const text of [label, description]) assert.ok(text['pt-BR'] && text.en)
  })

  // Their lists document defaults that hide rows; a whole read that misses one removes it from the lake.
  it('nenhuma lê pessoas ou produtos até a medida 4', () => {
    const sources = (contaAzul.tables?.declared ?? []).map(({ source }) =>
      source.kind === 'OPERATION' ? source.operation : source.table,
    )
    assert.ok(!sources.includes(pessoas.id))
    assert.ok(!sources.includes(produtos.id))
  })

  it('a cópia de vendas traz uma linha por venda, com a data no seu fuso', async () => {
    const table = contaAzul.tables?.declared.find(({ name }) => name === 'vendas')
    const fake = contaAzulFake()
    const rows = await walkTable(await tableReachOf(contaAzul, fake), table ?? assert.fail())
    assert.equal(rows.length, 3)
    assert.equal(rows[0]?.data_alteracao, '2026-01-01T11:00:00.25-03:00')
    assert.deepEqual(fake.asked(), [
      '/v1/pessoas/conta-conectada',
      '/v1/venda/busca?pagina=1&tamanho_pagina=1000',
    ])
  })

  it('a credencial fica exclusiva até a medida da gravação', () => {
    assert.equal(contaAzul.auth.credentialClass, 'EXCLUSIVE')
  })
})

describe('os filtros que a documentação dá por padrão', () => {
  async function read(operation: typeof pessoas | typeof produtos, input: object) {
    const fake = contaAzulFake()
    const granted = await signedIn(fake)
    const request = requestOf(operation, input, { ref: null }, AT)
    const answered = operation.answer(
      await answerOf(fake, toRequest(contaAzul, request, granted.accessToken)),
    )
    assert.equal(answered.kind, 'OK')
    return { query: request.query, rows: answered.kind === 'OK' ? answered.value.linhas : [] }
  }

  it('pessoas manda o perfil e o tipo pedidos, e só assim traz um fornecedor pessoa jurídica', async () => {
    const supplier = await read(pessoas, { tipo_perfil: 'Fornecedor', tipos_pessoa: 'Jurídica' })
    assert.deepEqual(supplier.query, { tipo_perfil: 'Fornecedor', tipos_pessoa: 'Jurídica' })
    assert.deepEqual(
      supplier.rows.map((row) => row.nome),
      ['Pessoa Inventada 2'],
    )
    const unnamed = await read(pessoas, {})
    assert.ok(unnamed.rows.every((row) => row.tipo_pessoa === 'FISICA'))
    assert.ok(!unnamed.rows.some((row) => row.nome === 'Pessoa Inventada 2'))
  })

  it('produtos manda a situação pedida, e só assim traz um inativo', async () => {
    const inactive = await read(produtos, { status: 'INATIVO' })
    assert.deepEqual(inactive.query, { status: 'INATIVO' })
    assert.deepEqual(
      inactive.rows.map((row) => row.status),
      ['INATIVO'],
    )
    const unnamed = await read(produtos, {})
    assert.ok(unnamed.rows.every((row) => row.status === 'ATIVO'))
  })
})
