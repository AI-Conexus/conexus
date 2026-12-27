import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { limitIdle } from '../../infra/database/test-idle.ts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { databasesOn, fields } from './test-database-connections.ts'

const MADE = [
  'access/service_tokens',
  'cfd_tunnel',
  'access/policies',
  'access/apps',
  'dns_records',
]

test('ligar pela ponte cria o túnel, o registro, a aplicação e o token daquela ligação', async (t) => {
  const { cloudflare, linked, rows } = await databasesOn(t)
  const id = await linked()
  assert.deepEqual(
    cloudflare
      .held()
      .map((each) => [each.kind, each.name])
      .sort(),
    [
      ['app', `ponte-${id}`],
      ['policy', `ponte-${id}`],
      ['record', `ponte-${id}.conexus.fun`],
      ['token', `ponte-${id}`],
      ['tunnel', `ponte-${id}`],
    ],
  )
  const [tunnel] = cloudflare.of('tunnel')
  const [record] = cloudflare.of('record')
  const [app] = cloudflare.of('app')
  const [policy] = cloudflare.of('policy')
  const [token] = cloudflare.of('token')
  assert.deepEqual(Object(tunnel?.body.config).ingress, [
    { hostname: `ponte-${id}.conexus.fun`, service: 'tcp://10.0.0.5:5432' },
    { service: 'http_status:404' },
  ])
  assert.equal(record?.body.content, `${tunnel?.id}.cfargotunnel.com`)
  assert.equal(record?.body.proxied, true)
  assert.equal(app?.body.service_auth_401_redirect, true)
  assert.deepEqual(policy?.body.include, [{ service_token: { token_id: token?.id } }])
  assert.equal(policy?.body.decision, 'non_identity')
  const [reach] = await rows('select * from connectors.database_reach')
  assert.equal(Object(reach).hostname, `ponte-${id}.conexus.fun`)
  assert.equal(Object(reach).tunnel_id, tunnel?.id)
})

test('pela internet nada é criado na Cloudflare e não há comando', async (t) => {
  const { ana, cloudflare, linked, commandOf } = await databasesOn(t)
  const id = await linked({ reach: 'DIRECT' })
  assert.equal(cloudflare.calls.length, 0)
  const command = await commandOf(ana, id)
  assert.equal(codeOf(command), 'BRIDGE_NOT_APPLICABLE')
})

test('uma criação que falha no meio não deixa recurso nem ligação', async (t) => {
  const { ana, cloudflare, link, rows } = await databasesOn(t)
  for (const step of MADE) {
    cloudflare.refuse('POST', step)
    const refused = await link(ana, { name: `Banco ${step}` })
    assert.deepEqual(
      [refused.statusCode >= 500, codeOf(refused)],
      [true, 'BRIDGE_UNAVAILABLE'],
      step,
    )
    assert.deepEqual(cloudflare.held(), [], step)
    assert.deepEqual(await rows('select id from connectors.connection'), [], step)
  }
})

test('uma ligação que desfaz no commit não deixa a ponte criada', async (t) => {
  const { cloudflare, ana, link, rows } = await databasesOn(t)
  // A deferred trigger refuses at COMMIT, after the whole bridge was made.
  await rows(`create function connectors.refuse_commit() returns trigger language plpgsql
    as $$ begin raise exception 'refused at commit'; end $$`)
  await rows(`create constraint trigger refuse_commit after insert on connectors.database_reach
    deferrable initially deferred for each row execute function connectors.refuse_commit()`)
  const refused = await link(ana)
  assert.equal(refused.statusCode, 500, refused.body)
  assert.equal(cloudflare.calls.filter((each) => each.method === 'POST').length, MADE.length)
  assert.deepEqual(cloudflare.held(), [])
  assert.deepEqual(await rows('select id from connectors.connection'), [])
})

test('uma Cloudflare lenta não derruba a transação de ligar nem a de desligar', async (t) => {
  // The Hub drops an idle transaction after 1 s here and waits 2 s for a reply (10 s and 15 s in
  // production): six calls in series pass the first, and eleven to take it down pass the second.
  const { cloudflare, hub, ana, link, unlink } = await databasesOn(t, undefined, {
    readDeadlineMs: 2_000,
  })
  await limitIdle(hub.test, 1_000)
  cloudflare.slow(250)
  const made = await link(ana)
  assert.equal(made.statusCode, 201, made.body)
  const deleted = await unlink(ana, Object(made.json()).connection.id)
  assert.equal(deleted.statusCode, 200, deleted.body)
  assert.deepEqual(cloudflare.held(), [])
})

test('a mesma criação repetida, mesmo ao mesmo tempo, faz uma ponte só', async (t) => {
  const { ana, cloudflare, link, rows } = await databasesOn(t)
  const key = randomUUID()
  const answers = await Promise.all([link(ana, { key }), link(ana, { key }), link(ana, { key })])
  const done = answers.filter((answer) => answer.statusCode === 201)
  assert.ok(done.length >= 1, answers.map((answer) => answer.body).join())
  assert.equal(cloudflare.of('tunnel').length, 1)
  assert.equal(cloudflare.held().length, 5)
  assert.equal((await rows('select id from connectors.connection')).length, 1)
  const again = await link(ana, { key })
  assert.equal(again.statusCode, 201)
  assert.equal(cloudflare.held().length, 5)
  const changed = await link(ana, { key, credential: fields({ host: '10.0.0.6' }) })
  assert.equal(codeOf(changed), 'IDEMPOTENCY_CONFLICT')
})

test('um nome repetido é recusado antes de qualquer recurso', async (t) => {
  const { ana, cloudflare, linked, link } = await databasesOn(t)
  await linked()
  const made = cloudflare.calls.length
  const refused = await link(ana)
  assert.equal(codeOf(refused), 'CONNECTION_NAME_TAKEN')
  assert.equal(cloudflare.calls.length, made)
})

test('o comando leva o token do túnel, só para dono ou administrador', async (t) => {
  const { hub, ana, carla, cloudflare, linked, commandOf } = await databasesOn(t)
  const id = await linked()
  const [tunnel] = cloudflare.of('tunnel')
  const token = Buffer.from(`tunnel-token-${tunnel?.id}`).toString('base64')
  assert.equal(JSON.stringify(cloudflare.calls).includes(token), false)
  const read = await commandOf(ana, id)
  assert.equal(Object(read.json()).command, `cloudflared service install ${token}`)
  assert.equal((await commandOf(carla, id)).statusCode, 404)
  assert.equal(JSON.stringify(hub.lines).includes(token), false)
})

test('trocar host, porta ou modo é recusado e nada muda', async (t) => {
  const { ana, cloudflare, linked, relink, rows } = await databasesOn(t)
  const id = await linked()
  const before = cloudflare.calls.length
  for (const [credential, reach] of [
    [fields({ host: '10.0.0.6' }), 'CLOUDFLARE'],
    [fields({ host: '10.0.0.5', port: '5433' }), 'CLOUDFLARE'],
    [fields(), 'DIRECT'],
    // The same address: the mode alone is refused.
    [fields({ host: '10.0.0.5' }), 'DIRECT'],
  ] as const) {
    const refused = await relink(ana, id, credential, reach)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [422, 'REACH_FIXED'])
  }
  assert.equal(cloudflare.calls.length, before)
  const [row] = await rows('select revision from connectors.connection where id = $1', [id])
  assert.equal(Number(Object(row).revision), 0)
})

test('conectar de novo troca a senha e mantém a ponte e o token', async (t) => {
  const { ana, cloudflare, linked, relink } = await databasesOn(t)
  const id = await linked()
  const held = cloudflare.held().map((each) => each.id)
  const before = cloudflare.calls.length
  const sent = await relink(ana, id, fields({ host: '10.0.0.5', password: 'outra' }))
  assert.equal(sent.statusCode, 200, sent.body)
  assert.equal(cloudflare.calls.length, before)
  assert.deepEqual(
    cloudflare.held().map((each) => each.id),
    held,
  )
})

test('apagar a ligação apaga a ponte dela e só a dela', async (t) => {
  const { ana, cloudflare, linked, unlink, rows } = await databasesOn(t)
  const id = await linked()
  const other = cloudflare.plant('tunnel', 'ponte-de-outro')
  const deleted = await unlink(ana, id)
  assert.equal(deleted.statusCode, 200, deleted.body)
  assert.deepEqual(
    cloudflare.held().map((each) => each.id),
    [other],
  )
  assert.deepEqual(await rows('select * from connectors.database_reach'), [])
})

test('nenhuma falha no meio do desligar deixa o nome da ponte sem o Access na frente', async (t) => {
  const { cloudflare, ana, linked, unlink } = await databasesOn(t)
  for (const step of MADE) {
    const id = await linked({ name: `Banco ${step}` })
    cloudflare.refuse('DELETE', step)
    const refused = await unlink(ana, id)
    assert.equal(codeOf(refused), 'BRIDGE_UNAVAILABLE', step)
    const held = new Set(cloudflare.held().map((each) => each.kind))
    assert.ok(!held.has('record') || (held.has('app') && held.has('policy')), step)
    assert.equal((await unlink(ana, id)).statusCode, 200, step)
    assert.deepEqual(cloudflare.held(), [], step)
  }
})

test('o Access existe antes de o nome da ponte existir', async (t) => {
  const { cloudflare, linked } = await databasesOn(t)
  await linked()
  const made = cloudflare.calls
    .filter((each) => each.method === 'POST')
    .map((each) => each.path.split('/').slice(-1)[0])
  assert.ok(made.indexOf('apps') < made.indexOf('dns_records'), made.join(' '))
})

test('um registro que aponta para o recurso de outro não apaga nada', async (t) => {
  const { ana, cloudflare, linked, unlink, rows } = await databasesOn(t)
  const id = await linked()
  const other = cloudflare.plant('tunnel', 'ponte-de-outro')
  await rows('update connectors.database_reach set tunnel_id = $1', [other])
  const before = cloudflare.held().length
  const refused = await unlink(ana, id)
  assert.equal(codeOf(refused), 'BRIDGE_RECORD_MISMATCH')
  assert.equal(cloudflare.held().length, before)
  assert.equal((await rows('select id from connectors.connection')).length, 1)
})

test('uma exclusão recusada pela Cloudflare mantém a ligação e o registro', async (t) => {
  const { ana, cloudflare, linked, unlink, rows } = await databasesOn(t)
  const id = await linked()
  cloudflare.refuse('DELETE', 'cfd_tunnel/', 500)
  const refused = await unlink(ana, id)
  assert.equal(codeOf(refused), 'BRIDGE_UNAVAILABLE')
  assert.equal((await rows('select * from connectors.database_reach')).length, 1)
  assert.equal((await unlink(ana, id)).statusCode, 200)
  assert.deepEqual(cloudflare.held(), [])
})

test('um desligar que falha no meio não deixa "Funcionando", e repetir termina', async (t) => {
  const { cloudflare, ana, linked, unlink, rows } = await databasesOn(t)
  const id = await linked()
  await rows(
    `update connectors.connection set state = 'ACTIVE', tested_at = now(), tested_by = 'x'`,
  )
  cloudflare.refuse('DELETE', 'access/apps')
  const failed = await unlink(ana, id)
  assert.equal(codeOf(failed), 'BRIDGE_UNAVAILABLE', failed.body)
  assert.deepEqual(await rows('select state, tested_at from connectors.connection'), [
    { state: 'REMOVING', tested_at: null },
  ])
  assert.equal((await unlink(ana, id)).statusCode, 200)
  assert.deepEqual(cloudflare.held(), [])
  assert.deepEqual(await rows('select id from connectors.connection'), [])
})
