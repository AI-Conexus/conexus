import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { SourceTableId } from '@conexus/contracts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import { call } from '../../testing/test-hub.ts'
import {
  DAILY,
  finished,
  lakeCopyOn,
  NOTAS,
  runsOf,
} from '../lakehouse/ingestion/test-lake-copy.ts'
import { discovering } from '../lakehouse/ingestion/test-lake-database.ts'
import { moveOn } from '../lakehouse/transformation/test-table-move.ts'
import { appCalls } from './test-app-calls.ts'
import {
  completeOf,
  consentAt,
  linkMercadoLivre,
  mercadoLivreOn,
  startOf,
  testOf,
} from './test-connections.ts'

// What Desligar leaves behind when it stops midway: the state alone, written as it writes it.
const REMOVING = `update connectors.connection set state = 'REMOVING' where id = $1`
const STATE = 'select state from connectors.connection where id = $1'

async function mercadoLivreLinked(on: Awaited<ReturnType<typeof mercadoLivreOn>>) {
  const linked = await linkMercadoLivre(on.hub, on.ana, on.companyId)
  return String(Object(linked.json()).connection.id)
}

test('a chave recusada na renovação não tira a ligação de "Desligando"', async (t) => {
  const on = await mercadoLivreOn(t)
  // A key inside the five-minute margin, so the next Testar renews it.
  on.fake.switches.expiresInSeconds = 60
  const id = await mercadoLivreLinked(on)
  on.fake.switches.revoke = true
  on.fake.switches.slowMilliseconds = 500
  const testing = Promise.resolve(testOf(on.hub, on.ana, on.base, id))
  await setTimeout(150)

  await on.hub.test.asOwner(REMOVING, [id])

  assert.equal(codeOf(await testing), 'CONNECTION_REMOVING')
  assert.deepEqual(await on.hub.test.asOwner(STATE, [id]), [{ state: 'REMOVING' }])
})

test('uma leitura de app recusada pelo fornecedor não tira a ligação de "Desligando"', async (t) => {
  const held = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  let refusing = false
  const real = globalThis.fetch
  // Mocked before the Hub is built, which takes the `fetch` there is then.
  t.mock.method(globalThis, 'fetch', async (...sent: Parameters<typeof fetch>) => {
    if (!refusing) return real(...sent)
    asked.resolve()
    await held.promise
    return new Response('Unauthorized', { status: 401 })
  })
  const on = await appCalls(t)
  const id = await on.connect('Matriz')
  refusing = true
  const reading = Promise.resolve(on.read())
  await asked.promise

  await on.hub.test.asOwner(REMOVING, [id])
  held.resolve()

  await reading
  assert.deepEqual(await on.hub.test.asOwner(STATE, [id]), [{ state: 'REMOVING' }])
})

test('um app não usa uma ligação "Desligando", e o provedor não é chamado', async (t) => {
  const on = await appCalls(t)
  const id = await on.connect('Matriz')
  const before = Object((await on.read()).json())
  await on.hub.test.asOwner(REMOVING, [id])
  on.fake.switches.busyReads = 1

  const after = Object((await on.read()).json())

  assert.equal(before.kind, 'OK')
  assert.equal(after.kind, 'NOT_GRANTED')
  assert.equal(on.fake.switches.busyReads, 1, 'nothing reached the provider')
})

test('Conectar de novo por autorização recusa "Desligando", ao começar e ao voltar', async (t) => {
  const on = await mercadoLivreOn(t)
  const id = await mercadoLivreLinked(on)
  const started = await startOf(on.hub, on.ana, on.companyId, { connectionId: id })
  const back = await consentAt(Object(started.json()).url)
  await on.hub.test.asOwner(REMOVING, [id])

  const returned = await completeOf(on.hub, on.ana, on.companyId, back.signInId, {
    code: back.code,
  })
  const again = await startOf(on.hub, on.ana, on.companyId, { connectionId: id })

  assert.deepEqual(
    [returned, again].map((each) => [each.statusCode, codeOf(each)]),
    Array.from({ length: 2 }, () => [409, 'CONNECTION_REMOVING']),
  )
  assert.deepEqual(await on.hub.test.asOwner(STATE, [id]), [{ state: 'REMOVING' }])
})

test('num banco "Desligando", a descoberta que termina não grava e Reler recusa', async (t) => {
  const on = await discovering(t)
  const run = await on.started()
  await on.rows(REMOVING, [on.id])

  await on.ended(run, {
    kind: 'COMPLETE',
    tables: [
      { schema: 'public', table: 'vendas', source: SourceTableId.parse('public__vendas'), key: [] },
    ],
  })
  const again = await on.discover()

  assert.deepEqual([again.statusCode, codeOf(again)], [409, 'CONNECTION_REMOVING'])
  assert.deepEqual(await on.rows('select * from connectors.discovered_table'), [])
  assert.deepEqual(await on.rows(STATE, [on.id]), [{ state: 'REMOVING' }])
})

test('Conectar de novo um banco "Desligando" recusa, e o estado fica', async (t) => {
  const on = await discovering(t)
  await on.rows(REMOVING, [on.id])

  const again = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    credential: {
      host: '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: on.password,
    },
  })

  assert.deepEqual([again.statusCode, codeOf(again)], [409, 'CONNECTION_REMOVING'])
  assert.deepEqual(await on.rows(STATE, [on.id]), [{ state: 'REMOVING' }])
})

test('Mover uma Silver de uma ligação "Desligando" recusa, sem renomear no lago', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.rows(`update connectors.connection set state = 'REMOVING'`)
  const before = await on.record()

  const refused = await on.move('silver', 'sankhya__notas', 'vendas')

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'CONNECTION_REMOVING'])
  assert.deepEqual(await on.record(), before)
  assert.equal(on.renames(), 0)
  const listed = await call(on.hub, on.ana, 'GET', `/api/companies/${on.companyId}/connections`)
  assert.equal(Object(listed.json()).connections[0].state, 'REMOVING')
})

test('Rodar agora que chega enquanto Desligar grava "Desligando" espera a gravação e recusa', async (t) => {
  const on = await lakeCopyOn(t)
  const id = await on.linked()
  assert.equal((await on.put(id, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, id, [NOTAS.name, 'sankhya__notas_excluidas'])
  const rounds = (await runsOf(on, id)).length

  const refused = await withOwnerLock(on.hub.test, REMOVING, [id], async (release) => {
    const running = Promise.resolve(on.run(id))
    await queued(on.hub.test, 1, running)
    await release()
    return running
  })

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'CONNECTION_REMOVING'])
  assert.equal((await runsOf(on, id)).length, rounds)
})
