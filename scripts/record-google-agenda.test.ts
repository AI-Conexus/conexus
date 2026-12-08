import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { z } from 'zod'
import { googleAgenda } from '../packages/connectors/src/google-agenda/definition.ts'
import { APP, rawsOf, removeRawFolders, run, runCopy } from './record-google-agenda-fake.ts'
import { swappedSession } from './record-google-agenda-swap.ts'
import { keysOf } from './record-google-agenda-wire.ts'

after(removeRawFolders)

const Swapped = z.object({
  items: z.array(z.looseObject({ id: z.string(), recurringEventId: z.string().optional() })),
})

test('a sessão mede que renovar não encerra a chave anterior e guarda cada corpo', async () => {
  const done = await run()
  assert.equal(done.findings.verdict, 'SHAREABLE')
  assert.deepEqual(done.waited, [10 * 60_000])
  assert.equal(done.findings.updatedMinIsInclusive, true)
  assert.equal(done.findings.cancelledRowsCarryUpdated, false)
  assert.equal(done.findings.maxResultsMayChangeBetweenPages, true)
  assert.equal(done.findings.newRefreshKeySent, false)
  assert.deepEqual(done.findings.deletedEventFields, ['id', 'status', 'updated'])
  const status = Object.fromEntries(rawsOf(done.out).map((raw) => [raw.case, raw.status]))
  assert.equal(status['recusa-sem-escopo'], 403)
  assert.equal(status['recusa-chave-errada'], 401)
  assert.equal(status['recusa-instante-antigo'], 410)
  assert.equal(status['recusa-codigo'], 400)
  assert.equal(status['recusa-segredo'], 401)
  assert.equal(status['recusa-renovacao'], 400)
  assert.equal(status.conta, 200)
  assert.equal(status['eventos-completa-1'], 200)
})

test('o primeiro login não pede a agenda e o segundo pede o que o conector declara', async () => {
  const done = await run()
  const scopes = done.asked.map((url) => url.searchParams.get('scope'))
  assert.deepEqual(scopes, [
    'openid email',
    'openid email https://www.googleapis.com/auth/calendar.events.readonly',
  ])
})

test('nenhuma chave vai para um arquivo nem para o terminal, e o bearer não vai à origem do token', async () => {
  const done = await run()
  const everything = `${done.text}\n${done.said.join('\n')}`
  for (const secret of [
    APP.clientSecret,
    'access-invented',
    'refresh-invented',
    'code-invented',
    'signature-invented',
  ])
    assert.equal(everything.includes(secret), false, secret)
  assert.equal(done.said.join('\n').includes(APP.clientId), false)
  assert.equal(done.said.join('\n').includes('pessoa@'), false)
  for (const request of done.world.seen) {
    const { origin } = new URL(request.url)
    if (origin === 'https://oauth2.googleapis.com')
      assert.equal(request.headers.get('authorization'), null)
    else assert.equal(origin, 'https://www.googleapis.com')
  }
})

test('uma renovação que encerra a chave anterior dá EXCLUSIVE', async () => {
  const done = await run({ renewalEndsKeys: true })
  assert.equal(done.findings.verdict, 'EXCLUSIVE')
  assert.equal(done.findings.reads['K1 right after K2'], 401)
})

test('um clique antes de apagar guarda a leitura sem mudança à parte e pergunta de novo', async () => {
  const done = await run({ clicksEarly: true })
  function ids(name: string) {
    const raw = rawsOf(done.out).find((one) => one.case === name)
    return Swapped.parse(raw?.body).items.map((row) => row.id)
  }
  assert.equal(ids('eventos-sem-mudanca').includes('realid3'), false)
  assert.equal(ids('eventos-apagado').includes('realid3'), true)
})

test('sem a caixa da agenda marcada a sessão para', async () => {
  await assert.rejects(run({ boxUnticked: true }), /calendar box/)
})

test('o arquivo de chaves errado é recusado sem que a mensagem o cite', () => {
  const redirect = 'http://localhost:8765/integrations/return'
  const web = { client_id: 'id-1', client_secret: 'segredo-que-nao-sai', redirect_uris: [redirect] }
  assert.deepEqual(keysOf(JSON.stringify({ web }), redirect), {
    clientId: 'id-1',
    clientSecret: 'segredo-que-nao-sai',
  })
  for (const [text, message] of [
    ['{"web":{"client_secret":"segredo-que-nao-sai"', /not JSON/],
    [JSON.stringify({ installed: web }), /Web application/],
    [JSON.stringify({ web: { ...web, redirect_uris: [] } }), /redirect address/],
  ] as const)
    assert.throws(
      () => keysOf(text, redirect),
      (error: Error) => message.test(error.message) && !error.message.includes('segredo'),
    )
})

test('a troca não deixa título, local, id nem endereço reais, e guarda datas, regra e situação', async () => {
  const done = await run()
  const recordings = swappedSession(rawsOf(done.out), googleAgenda)
  const text = JSON.stringify(recordings)
  for (const real of [
    'dentista',
    'Rua Verdadeira',
    'Feriado',
    'realid',
    'pessoa@',
    '998877665544332211009',
    '123456789012',
    'page-2',
  ])
    assert.equal(text.includes(real), false, real)
  for (const kept of [
    'RRULE:FREQ=WEEKLY;BYDAY=TU',
    'cancelled',
    '2026-12-01T10:00:00-03:00',
    'insufficientPermissions',
    'invalid_grant',
  ])
    assert.ok(text.includes(kept), kept)
  function body(name: string) {
    return Swapped.parse(recordings.find((one) => one.case === name)?.body)
  }
  const series = body('eventos-completa-1').items
  assert.equal(series[1]?.recurringEventId, series[0]?.id)
  assert.equal(series[1]?.id, `${series[0]?.id}_20261208T130000Z`)
  assert.equal(body('eventos-alterados-no-instante').items.at(-1)?.id !== undefined, true)
})

test('um endereço que sobra fora do lugar esperado recusa a troca', () => {
  const raw = {
    case: 'x',
    method: 'GET',
    path: '/x',
    query: {},
    status: 403,
    body: { error: { message: 'ask alguem@empresa-real.test' } },
    recordedAt: '2026-12-07',
  }
  assert.throws(() => swappedSession([raw], googleAgenda), /nothing is saved/)
})

test('a sessão da cópia guarda o evento livre e particular e a página sem eventos', async () => {
  const done = await runCopy()
  const raws = rawsOf(done.out)
  assert.deepEqual(
    raws.map((raw) => raw.case),
    ['eventos-livre-particular', 'eventos-vazia', 'troca'],
  )
  assert.equal(done.asked.length, 1, 'one login')
  assert.deepEqual(done.waited, [], 'nothing to wait for')
  const [marked, empty] = swappedSession(raws, googleAgenda)
  assert.partialDeepStrictEqual(marked?.body, {
    items: [{ transparency: 'transparent', visibility: 'private' }],
  })
  assert.equal(JSON.stringify(marked).includes('consulta'), false)
  assert.deepEqual(empty?.body, { items: [] })
})
