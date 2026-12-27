import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { codeOf } from '../../platform/identity/test-library.ts'
import { call, post } from '../../testing/test-hub.ts'
import { lakeCopyOn } from '../lakehouse/ingestion/test-lake-copy.ts'
import { connectionsOn, linkSankhya, testOf } from './test-connections.ts'

test('conectar de novo no Sankhya: as chaves novas na mesma ligação', async (t) => {
  const { hub, fake, ana, carla, base } = await connectionsOn(t)
  const wrong = { ...fake.credential, clientSecret: 'segredo-errado' }
  const { connection } = Object((await linkSankhya(hub, ana, base, wrong)).json())
  const refused = Object((await testOf(hub, ana, base, connection.id)).json())
  assert.equal(refused.connection.state, 'NEEDS_REAUTH')
  const credential = `${base}/${connection.id}/credential`
  function read() {
    return hub.test.asOwner('select sealed, revision, state from connectors.connection')
  }
  const before = await read()

  const invalid = await call(hub, ana, 'PUT', credential, {
    credential: { ...fake.credential, extra: 'x' },
  })
  assert.deepEqual([invalid.statusCode, codeOf(invalid)], [422, 'CONNECTION_CREDENTIAL_INVALID'])
  const byMember = await call(hub, carla, 'PUT', credential, { credential: fake.credential })
  assert.deepEqual([byMember.statusCode, codeOf(byMember)], [404, 'NOT_FOUND'])
  assert.deepEqual(await read(), before)

  const again = await call(hub, ana, 'PUT', credential, { credential: fake.credential })
  assert.equal(again.statusCode, 200)
  const changed = Object(again.json()).connection
  assert.deepEqual(
    [changed.id, changed.name, changed.state, changed.testedAt, changed.testedBy],
    [connection.id, 'Matriz', 'NEW', null, null],
  )
  const [after] = await read()
  assert.equal(after?.revision, Number(before[0]?.revision) + 1)
  assert.notDeepEqual(after?.sealed, before[0]?.sealed)
  const working = Object((await testOf(hub, ana, base, connection.id)).json())
  assert.deepEqual([working.result, working.connection.state], ['WORKING', 'ACTIVE'])

  const gone = await call(hub, ana, 'PUT', `${base}/${crypto.randomUUID()}/credential`, {
    credential: fake.credential,
  })
  assert.deepEqual([gone.statusCode, codeOf(gone)], [404, 'CONNECTION_NOT_FOUND'])
})

test('uma chamada que abriu a chave antiga e esperava a vez não deixa a sessão dela para a chave nova', async (t) => {
  const { hub, fake, ana, base } = await connectionsOn(t)
  const old = { ...fake.credential, clientSecret: 'segredo-antigo' }
  const { connection } = Object((await linkSankhya(hub, ana, base, old)).json())
  fake.switches.loginDelayMilliseconds = 1000
  // The first holds the connection's turn at the login; the second has read the old key and waits.
  const first = testOf(hub, ana, base, connection.id)
  await sleep(200)
  const waiting = testOf(hub, ana, base, connection.id)
  await sleep(200)
  const again = await call(hub, ana, 'PUT', `${base}/${connection.id}/credential`, {
    credential: fake.credential,
  })
  assert.equal(again.statusCode, 200, again.body)
  await Promise.all([first, waiting])
  fake.switches.loginDelayMilliseconds = 0

  const tested = Object((await testOf(hub, ana, base, connection.id)).json())

  assert.deepEqual([tested.result, tested.connection.state], ['WORKING', 'ACTIVE'])
})

test('uma leitura do dicionário cuja sessão fecha no meio acaba como fonte fora de alcance, sem erro interno', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.fake.switches.delayMilliseconds = 500
  const list = `${on.base}/${connection}/lake-tables`
  assert.equal((await post(on.hub, on.ana, `${list}/refresh`, {})).statusCode, 202)
  await sleep(250)

  const url = `${on.base}/${connection}/credential`
  const again = await call(on.hub, on.ana, 'PUT', url, { credential: on.fake.credential })
  assert.equal(again.statusCode, 200, again.body)
  for (;;) {
    if (Object((await on.get(connection)).json()).dictionary.reading !== true) break
    await sleep(50)
  }

  const failed = on.hub.lines.filter((line) => line.message === 'DICTIONARY_READ_FAILED')
  assert.deepEqual(failed, [])
})
