import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AccountRef,
  authorizeUrl,
  codeRequest,
  connectorSkill,
  inProbeOrder,
  Rows,
  readSkill,
  refreshRequest,
  requestOf,
  toolNameOf,
  toRequest,
} from '@conexus/connector-sdk'
import { runConformance, SENT_AT } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { connectorOf } from '../index.ts'
import { mercadoLivre } from './definition.ts'
import { mercadoLivreFake } from './fake.ts'
import { docsOf } from './operations/route.ts'
import { authorize, getWith, grant, probeAll, startSignIn } from './test-session.ts'

runConformance(mercadoLivre, mercadoLivreFake())

const auth = mercadoLivre.auth

test('o Mercado Livre é achado pelo id', () => {
  assert.equal(connectorOf('mercado-livre'), mercadoLivre)
  assert.equal(connectorOf('Mercado-Livre'), undefined)
})

test('são 27 leituras em 11 assuntos, cada uma um GET na origem fixa, com a sua página da documentação', () => {
  assert.equal(mercadoLivre.operations.length, 27)
  assert.equal(Object.keys(mercadoLivre.subjects).length, 11)
  for (const operation of inProbeOrder(mercadoLivre)) {
    assert.equal(operation.class, 'read', operation.id)
    assert.ok(docsOf(operation), `${operation.id} cites its page`)
    const input = operation.probe(new Map())
    if (input === null) continue
    const request = requestOf(operation, input, { ref: AccountRef.parse('123456789') }, SENT_AT)
    assert.equal(request.method, 'GET', operation.id)
    const sent = toRequest(mercadoLivre, request, 'bearer')
    assert.equal(new URL(sent.url).origin, 'https://api.mercadolibre.com', operation.id)
  }
})

test('o logotipo é o símbolo, não a marca escrita', () => {
  assert.match(mercadoLivre.logo, /viewBox="0-23 150 150"/)
})

test('o dublê recusa um código usado duas vezes, um verificador errado e um redirect_uri diferente', async () => {
  const fake = mercadoLivreFake()
  const first = await startSignIn(fake)
  assert.equal((await first.exchange()).kind, 'OK')
  assert.equal((await first.exchange()).kind, 'GRANT_REFUSED', 'used twice')

  const wrongVerifier = await startSignIn(fake)
  assert.equal((await wrongVerifier.exchange({ verifier: 'other' })).kind, 'GRANT_REFUSED')
  assert.equal((await wrongVerifier.exchange()).kind, 'GRANT_REFUSED', 'spent by the failed try')

  const wrongRedirect = await startSignIn(fake)
  assert.equal(
    (await wrongRedirect.exchange({ redirectUri: 'https://hub.exemplo.test/other' })).kind,
    'GRANT_REFUSED',
  )
})

test('o dublê aceita o redirect_uri que o Hub configura e recusa o de fábrica', async () => {
  const fake = mercadoLivreFake({ redirectUri: 'https://hub.example.test/integrations/return' })
  assert.equal(fake.redirectUri, 'https://hub.example.test/integrations/return')
  assert.equal((await authorize(fake)).kind, 'OK')
  const factory = await startSignIn(fake)
  assert.equal(
    (await factory.exchange({ redirectUri: 'https://hub.exemplo.test/integrations/return' })).kind,
    'GRANT_REFUSED',
  )
})

test('o dublê recusa uma chave de renovação usada ou antiga', async () => {
  const fake = mercadoLivreFake()
  const granted = await authorize(fake)
  assert.equal(granted.kind, 'OK')
  if (granted.kind !== 'OK') return
  const renewed = await grant(fake, refreshRequest(auth, fake.app, granted.refreshToken ?? ''))
  assert.equal(renewed.kind, 'OK')
  const again = await grant(fake, refreshRequest(auth, fake.app, granted.refreshToken ?? ''))
  assert.equal(again.kind, 'GRANT_REFUSED', 'used')
  assert.equal(fake.refreshes(), 1)
})

test('o dublê recusa o app errado e uma autorização recusada pela pessoa volta com o erro', async () => {
  const fake = mercadoLivreFake()
  const wrong = await grant(
    fake,
    codeRequest(
      auth,
      { clientId: 'other', clientSecret: 'other' },
      { code: 'c', verifier: 'v', redirectUri: fake.redirectUri },
    ),
  )
  assert.equal(wrong.kind, 'APP_REFUSED')

  fake.switches.refuse = true
  const page = authorizeUrl(
    auth,
    { clientId: fake.app.clientId, redirectUri: fake.redirectUri, state: 's', challenge: 'c' },
    mercadoLivre.origin,
  )
  const back = new URL((await fake.handle(new Request(page))).headers.get('location') ?? '')
  assert.equal(back.searchParams.get('error'), 'access_denied')
  assert.equal(back.searchParams.get('state'), 's')
})

test('um grupo de permissão recusado dá 403 só nas suas leituras', async () => {
  const fake = mercadoLivreFake()
  const granted = await authorize(fake)
  assert.equal(granted.kind, 'OK')
  if (granted.kind !== 'OK') return
  fake.switches.refuseGroups.add('vendas')
  const { accessToken } = granted
  function send(path: `/${string}`) {
    return getWith(fake, path, accessToken)
  }
  const refused = await send('/orders/2000000000001')
  assert.equal(refused.status, 403)
  assert.deepEqual(
    z.looseObject({ code: z.string() }).parse(refused.body).code,
    'PA_UNAUTHORIZED_RESULT_FROM_POLICIES',
  )
  assert.equal((await send('/trends/MLB')).status, 200)
})

test('só anuncios e perguntas nomeiam o cursor de varredura, no resumo, na entrada e no pedido', () => {
  const cursor = /scroll_?id|search_?type/i
  const scanning = new Set(['anuncios', 'perguntas'])
  for (const operation of mercadoLivre.operations) {
    assert.equal(
      cursor.test(JSON.stringify(z.toJSONSchema(operation.input))),
      scanning.has(operation.id),
      `${operation.id} input`,
    )
    assert.equal(
      cursor.test(operation.summary['pt-BR']),
      scanning.has(operation.id),
      `${operation.id} summary`,
    )
    const input = operation.probe(new Map())
    if (input === null) continue
    const request = requestOf(operation, input, { ref: AccountRef.parse('123456789') }, SENT_AT)
    assert.doesNotMatch(JSON.stringify(request), cursor, `${operation.id} probe request`)
  }
})

test('a skill diz o mesmo que os resumos: a varredura passa de mil e o filtro de alteração existe', () => {
  const { references } = readSkill(new URL('./skill/', import.meta.url))
  for (const name of ['anuncios.md', 'perguntas.md'])
    assert.match(references[name] ?? '', /`scan: true`.*`scrollId`/s, name)
  assert.match(references['vendas.md'] ?? '', /`changedFrom`/)
  for (const [name, text] of Object.entries(references))
    assert.doesNotMatch(text, /no way past 1000/, name)
})

test('o conector declara que o Mercado Livre conta o limite pelo aplicativo', () => {
  assert.deepEqual(mercadoLivre.callLimit, { countedBy: 'APP' })
})

test('um pedido que o Mercado Livre devolve parcial (206) é lido e diz que veio parcial', async () => {
  const fake = mercadoLivreFake()
  const granted = await authorize(fake)
  assert.equal(granted.kind, 'OK')
  if (granted.kind !== 'OK') return
  const pedido = mercadoLivre.operations.find((operation) => operation.id === 'pedido')
  assert.ok(pedido)
  const path = '/orders/2000000000001'
  const whole = pedido.answer(await getWith(fake, path, granted.accessToken))
  assert.ok(whole.kind === 'OK')
  assert.equal(Rows.parse(whole.value).parcial, undefined)
  fake.switches.partialOrders = true
  const partial = await getWith(fake, path, granted.accessToken)
  assert.equal(partial.status, 206)
  const answered = pedido.answer(partial)
  assert.ok(answered.kind === 'OK')
  const rows = Rows.parse(answered.value)
  assert.equal(rows.parcial, true)
  assert.equal(rows.linhas.length, 1)
})

test('a skill: diz que a ligação só lê pela parte gerada, e nunca nomeia ferramenta', () => {
  const { content, references } = connectorSkill(mercadoLivre, [])
  const text = [content, ...Object.values(references)].join('\n')
  assert.ok(content.includes('Esta ligação só lê.'))
  assert.ok(!content.includes('lê e escreve'))
  assert.ok(!text.includes('this connection only reads'))
  for (const operation of mercadoLivre.operations)
    assert.ok(!text.includes(toolNameOf(mercadoLivre, operation.id)), operation.id)
})

test('o número exato: o valor com centavos passa como o texto que o Mercado Livre escreveu, e a tarifa o lê', async () => {
  const sent = await probeAll(mercadoLivreFake())
  const orders = sent.find(({ operation }) => operation.id === 'pedidos')
  const rows = Rows.parse(orders?.value).linhas
  assert.match(z.string().parse(rows[0]?.total_amount), /^\d+\.\d+$/)
  const fee = sent.find(({ operation }) => operation.id === 'tarifaDeVenda')
  assert.equal(typeof z.object({ price: z.number() }).parse(fee?.input).price, 'number')
})
