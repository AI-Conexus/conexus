import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeRunId } from '@conexus/hub-api'
import { call } from '../identity/test-hub.ts'
import { copying, TABLES } from './test-lake-database.ts'

// Card #2425: an open round holds the connection's one place, so the reading waits for its end.
function connectAgain(on: Awaited<ReturnType<typeof copying>>, password: string) {
  return call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    credential: { host: '10.0.0.5', port: '5432', database: 'vendas', user: 'leitor', password },
  })
}

async function readingsAfter(on: Awaited<ReturnType<typeof copying>>, before: number) {
  await on.hub.lakeRuns.idle()
  const made = (await on.rounds()).slice(before)
  return made.map((round) => Object(round))
}

test('religar com uma cópia em andamento começa a leitura quando ela termina, uma vez', async (t) => {
  const on = await copying(t)
  const before = (await on.rounds()).length
  const both = await Promise.all([connectAgain(on, 'outra'), connectAgain(on, 'outra')])
  assert.deepEqual(
    both.map((answer) => answer.statusCode),
    [200, 200],
  )
  assert.deepEqual(await readingsAfter(on, before), [])

  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  const [proof, ...more] = await readingsAfter(on, before)
  assert.ok(proof?.discovery)
  assert.deepEqual(more, [])

  await on.ended(LakeRunId.parse(proof.id), { kind: 'COMPLETE', tables: TABLES })
  const after = await readingsAfter(on, before + 1)
  assert.deepEqual(
    after.map((round) => round.discovery),
    [false],
    'the copy comes back by itself',
  )
  assert.equal((await on.detail()).state, 'ACTIVE')
})

// The round a restarted Hub finds open ends by the sweep: nothing of the wait is in memory.
test('a leitura também começa quando é a varredura que encerra a rodada, e uma que falha não se repete', async (t) => {
  const on = await copying(t)
  const before = (await on.rounds()).length
  assert.equal((await connectAgain(on, 'outra')).statusCode, 200)
  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_TASK_LOST' }, 'SWEEP')
  const [proof, ...more] = await readingsAfter(on, before)
  assert.ok(proof?.discovery)
  assert.deepEqual(more, [])

  await on.ended(LakeRunId.parse(proof.id), {
    kind: 'ERROR',
    code: 'COPY_SOURCE_BRIDGE_OFFLINE',
  })
  assert.equal((await readingsAfter(on, before + 1)).length, 0)
})

test('senha errada e logo a certa: a certa é provada quando a leitura da errada termina', async (t) => {
  const on = await copying(t)
  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  const before = (await on.rounds()).length
  assert.equal((await connectAgain(on, 'errada')).statusCode, 200)
  const [wrong] = await readingsAfter(on, before)
  assert.ok(wrong?.discovery)
  assert.equal((await connectAgain(on, 'certa')).statusCode, 200)

  await on.ended(LakeRunId.parse(wrong.id), { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  const [right, ...more] = await readingsAfter(on, before + 1)
  assert.ok(right?.discovery)
  assert.deepEqual(more, [])
  assert.equal((await on.detail()).state, 'NEW')
})

// A login made meanwhile already said no: nothing tries the refused password again.
test('uma chave recusada antes de a rodada aberta terminar não é lida de novo', async (t) => {
  const on = await copying(t)
  const before = (await on.rounds()).length
  assert.equal((await connectAgain(on, 'errada')).statusCode, 200)
  await on.rows(`update connectors.connection set state = 'NEEDS_REAUTH' where id = $1`, [on.id])
  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  assert.deepEqual(await readingsAfter(on, before), [])
})
