import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ConnectionId } from '@conexus/contracts'
import { LakeRunId } from '@conexus/contracts'
import { call, post } from '../../../testing/test-hub.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import { DAILY, lakeCopyOn, NOTAS, runsOf } from './test-lake-copy.ts'

// Card #2424: every path that logs in tells the connection's one owner of the key's state.

/** A connection that works: linked and tested. */
async function working(on: LakeCopyOn) {
  const connection = await on.linked()
  const tested = await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.equal(tested.statusCode, 200, tested.body)
  assert.equal(await stateOf(on, connection), 'ACTIVE')
  return connection
}

async function stateOf(on: LakeCopyOn, connection: string) {
  const [row] = await on.rows('select state from connectors.connection where id = $1', [connection])
  return row?.state
}

/** The two dates the screen is sent of the company's one connection. */
async function datesOf(on: LakeCopyOn) {
  const listed = await call(on.hub, on.ana, 'GET', on.base)
  const [{ testedAt, refusedAt }] = Object(listed.json()).connections
  return { testedAt, refusedAt }
}

function noticesOf(on: LakeCopyOn) {
  return on.rows(
    'select person_id, kind, connection_id from notifications.notification order by created_at',
  )
}

async function lastRound(on: LakeCopyOn, connection: string) {
  await on.hub.lakeRuns.idle()
  const [round] = await on.rows(
    `select code, retry_at from copies.lake_run where connection_id = $1
     order by started_at desc limit 1`,
    [connection],
  )
  return round
}

/** Marks a table with a working key, so the round it starts is the only one. */
async function marked(on: LakeCopyOn, schedule: object = DAILY) {
  const connection = await working(on)
  const saved = await on.put(connection, { tables: [NOTAS], ...schedule })
  assert.equal(saved.statusCode, 200, saved.body)
  await on.hub.lakeRuns.idle()
  const [run] = await runsOf(on, connection)
  return { connection, run: LakeRunId.parse(run?.id) }
}

/** The task of the round that stopped saying the source refused the login it was given. */
function taskRefused(on: LakeCopyOn, run: LakeRunId) {
  return on.hub.lakeRuns.closeLakeRun(on.at, {
    run,
    end: { kind: 'ERROR', code: 'COPY_SOURCE_NEEDS_REAUTH', table: null, system: null },
    tables: [],
    cause: 'RESULT',
  })
}

function reconnect(on: LakeCopyOn, connection: ConnectionId) {
  return call(on.hub, on.ana, 'PUT', `${on.base}/${connection}/credential`, {
    credential: on.fake.credential,
  })
}

test('a cópia com o login recusado marca a ligação, não sobe máquina e avisa uma vez', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await working(on)
  on.fake.switches.keyRevoked = true
  const saved = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.equal(saved.statusCode, 200, saved.body)

  assert.deepEqual(await lastRound(on, connection), {
    code: 'COPY_SOURCE_NEEDS_REAUTH',
    retry_at: null,
  })
  assert.equal(await stateOf(on, connection), 'NEEDS_REAUTH')
  assert.equal(on.aws.tasks().length, 0)
  const notice = { person_id: on.ana.id, kind: 'CONNECTION_REFUSED', connection_id: connection }
  assert.deepEqual(await noticesOf(on), [notice])

  const logins = on.fake.loginAttempts()
  assert.equal((await on.run(connection)).statusCode, 202)
  assert.deepEqual(await lastRound(on, connection), {
    code: 'COPY_SOURCE_NEEDS_REAUTH',
    retry_at: null,
  })
  assert.equal(on.fake.loginAttempts(), logins, 'a refused key is not tried again')
  assert.equal(on.aws.tasks().length, 0)
  assert.equal(on.viewOf(await on.get(connection)).lake.kind, 'READY')
  assert.equal(on.fake.loginAttempts(), logins, 'nor by the screen')
  assert.deepEqual(await noticesOf(on), [notice], 'one notice per fall')
})

test('Atualizar lista com o login recusado marca a ligação e avisa', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await working(on)
  // The reading the working Testar started is over before the key is revoked.
  await on.hub.connectors.copies.idle()
  on.fake.switches.keyRevoked = true
  await on.readDictionary(connection)
  assert.equal(await stateOf(on, connection), 'NEEDS_REAUTH')
  assert.equal((await noticesOf(on)).length, 1)

  const bell = await call(on.hub, on.ana, 'GET', `/api/companies/${on.companyId}/notifications`)
  const [notice] = Object(bell.json()).notifications
  assert.deepEqual(
    [notice.kind, notice.connection.name, Object(bell.json()).unread],
    ['CONNECTION_REFUSED', 'Matriz', 1],
  )
})

test('a tarefa que diz login recusado marca a ligação da chave que ela levou', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, run } = await marked(on)
  await taskRefused(on, run)
  assert.equal(await stateOf(on, connection), 'NEEDS_REAUTH')
  assert.equal((await noticesOf(on)).length, 1)
})

test('a recusa da chave antiga não derruba a nova', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, run } = await marked(on)
  assert.equal((await reconnect(on, connection)).statusCode, 200)
  await taskRefused(on, run)
  assert.equal(await stateOf(on, connection), 'NEW')
  assert.deepEqual(await noticesOf(on), [])
})

test('queda de rede e erro do sistema não marcam a ligação', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await working(on)
  // The reading the working Testar started is over before the system starts failing.
  await on.hub.connectors.copies.idle()
  on.fake.switches.refuseStatus = 503
  on.fake.switches.refuse.add('consultar')
  await on.readDictionary(connection)
  await on.served.close()
  await on.readDictionary(connection)
  assert.equal(await stateOf(on, connection), 'ACTIVE')
  assert.deepEqual(await noticesOf(on), [])
})

test('reconectou e o login funcionou: a cópia começa sozinha', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, run } = await marked(on)
  await taskRefused(on, run)
  assert.equal((await reconnect(on, connection)).statusCode, 200)
  assert.equal((await runsOf(on, connection)).length, 1, 'a new key alone starts nothing')

  const tested = await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.equal(tested.statusCode, 200, tested.body)
  await on.hub.lakeRuns.idle()
  assert.equal((await runsOf(on, connection)).length, 2)

  await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  await on.hub.lakeRuns.idle()
  assert.equal((await runsOf(on, connection)).length, 2, 'testing a working one starts nothing')
})

// With no clock to try again, the round that ends refused on the old key is the last one unless the
// close starts another.
test('reconectou com uma rodada aberta na chave antiga: quando ela acaba recusada, outra começa', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, run } = await marked(on, { interval: 'MANUAL', startDate: null })
  on.fake.switches.keyRevoked = true
  await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.equal(await stateOf(on, connection), 'NEEDS_REAUTH')
  on.fake.switches.keyRevoked = false
  assert.equal((await reconnect(on, connection)).statusCode, 200)
  const tested = await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.equal(tested.statusCode, 200, tested.body)
  await on.hub.lakeRuns.idle()
  assert.equal((await runsOf(on, connection)).length, 1, 'the open round holds the place')

  await taskRefused(on, run)
  await on.hub.lakeRuns.idle()
  assert.equal((await runsOf(on, connection)).length, 2)
  assert.equal(await stateOf(on, connection), 'ACTIVE')
})

test('testar de novo uma chave recusada não muda a data da primeira recusa', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await working(on)
  assert.equal((await datesOf(on)).refusedAt, null)
  on.fake.switches.keyRevoked = true
  await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.notEqual((await datesOf(on)).refusedAt, null)
  const first = '2026-12-22T10:00:00.000Z'
  await on.rows('update connectors.connection set refused_at = $2 where id = $1', [
    connection,
    first,
  ])

  await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  const again = await datesOf(on)
  assert.equal(again.refusedAt, first)
  assert.ok(again.testedAt > first, 'the test itself is dated again')

  on.fake.switches.keyRevoked = false
  await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.equal((await datesOf(on)).refusedAt, null, 'a working key forgets the refusal')
})

test('uma ligação recusada antes de a data ser guardada fica sem data', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await working(on)
  // As the earlier Hub left it: refused, and dated with its last good test.
  await on.rows(
    `update connectors.connection set state = 'NEEDS_REAUTH', tested_at = $2 where id = $1`,
    [connection, '2026-12-07T10:00:00.000Z'],
  )
  assert.equal((await datesOf(on)).refusedAt, null)
  on.fake.switches.keyRevoked = true
  await post(on.hub, on.ana, `${on.base}/${connection}/test`, {})
  assert.equal((await datesOf(on)).refusedAt, null, 'the first refusal is not this one')
})
