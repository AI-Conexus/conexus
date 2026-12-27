import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { call, personOn } from '../../../testing/test-hub.ts'
import { until } from '../../../testing/test-until.ts'
import { counts, DAILY, finished, lakeCopyOn, NOTAS } from '../ingestion/test-lake-copy.ts'
import { leftRounds, marksOf } from '../ingestion/test-lake-parameters.ts'

const OPERATOR = { name: 'Operadora Teste', email: 'operadora@example.test', role: 'admin' }
const GONE = { copies: 0, tables: 0, runs: 0, parameters: 0 }

/**
 * A company whose copy ran once and left `left` older parameters besides, its operator's two lake
 * routes, and AWS's delete of a parameter, which a test makes silent or slow.
 */
async function lakeWithLeft(t: TestContext, left: number) {
  const aws = { silent: false, slowMs: 0 }
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      async deleteRun(...asked) {
        if (aws.silent) return { kind: 'NO_ANSWER' }
        await delay(aws.slowMs)
        return real.deleteRun(...asked)
      },
    }),
  })
  const operator = await personOn(on.hub, OPERATOR)
  const [company] = await on.rows('select name from auth.company where id = $1', [on.companyId])
  await on.rows(
    `insert into operations.client (company_id, cnpj, legal_name, attempt_key, registered_at)
     values ($1, '00000000000001', 'Empresa Teste Ltda', $1, now())`,
    [on.companyId],
  )
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas'])
  await leftRounds(on, connection, left)
  const url = `/api/clients/${on.companyId}/lake`
  function stateOf(answered: { statusCode: number; body: string; json(): unknown }) {
    return String(Object(answered.json()).lake?.state ?? `${answered.statusCode} ${answered.body}`)
  }
  return {
    ...{ on, aws, connection, stateOf },
    remove: () => call(on.hub, operator, 'DELETE', url, { name: String(company?.name) }),
    read: () => call(on.hub, operator, 'GET', url),
  }
}

async function readUntilGone(lake: Awaited<ReturnType<typeof lakeWithLeft>>) {
  for (let reads = 0; reads < 5; reads += 1) {
    if (lake.stateOf(await lake.read()) === 'NONE') return
  }
  assert.fail('the lake did not leave')
}

test('apagar o lago apaga toda credencial esquecida', async (t) => {
  const lake = await lakeWithLeft(t, 2)
  const removed = await lake.remove()
  assert.deepEqual([removed.statusCode, lake.stateOf(removed)], [202, 'DELETING'])
  await readUntilGone(lake)
  assert.deepEqual(await counts(lake.on), GONE)
})

test('a AWS calada deixa o lago em Apagando, sem código fora do contrato; com ela de volta, a leitura termina', async (t) => {
  const lake = await lakeWithLeft(t, 2)
  const before = await counts(lake.on)

  lake.aws.silent = true
  const removed = await lake.remove()
  assert.deepEqual([removed.statusCode, lake.stateOf(removed)], [202, 'DELETING'])
  const read = await lake.read()
  assert.deepEqual([read.statusCode, lake.stateOf(read)], [200, 'DELETING'])
  assert.deepEqual(await counts(lake.on), before, 'the copy stays')
  assert.equal(await marksOf(lake.on, lake.connection), 3, 'and its marks')

  lake.aws.silent = false
  await readUntilGone(lake)
  assert.deepEqual(await counts(lake.on), GONE)
})

test('apagar o lago com cem rodadas antigas e a AWS lenta: cada resposta em menos de 9 s, e cada leitura avança', async (t) => {
  const lake = await lakeWithLeft(t, 99)
  lake.aws.slowMs = 150
  let left = await marksOf(lake.on, lake.connection)
  assert.equal(left, 100)
  let ask = lake.remove
  while (left > 0) {
    const began = performance.now()
    const answered = await ask()
    const took = performance.now() - began
    assert.ok(took < 9_000, `answered in ${Math.round(took)} ms`)
    assert.equal(lake.stateOf(answered), 'DELETING')
    const now = await marksOf(lake.on, lake.connection)
    assert.ok(now < left, `${now} marks after ${left}`)
    left = now
    ask = lake.read
  }
  await readUntilGone(lake)
  assert.deepEqual(await counts(lake.on), GONE)
})

test('apagar o lago durante a partida: o lago espera em Apagando até a partida acabar, e não deixa parâmetro', async (t) => {
  const lake = await lakeWithLeft(t, 0)
  // The SDK repeats a silent request inside the call: both are held, and the start tries again.
  lake.on.aws.start.script('PutParameter', 'HELD')
  lake.on.aws.start.script('PutParameter', 'HELD')
  assert.equal((await lake.on.run(lake.connection)).statusCode, 202)
  await until(() => lake.on.aws.parameters().length === 1, 'the start wrote its parameter')

  const removed = await lake.remove()
  assert.deepEqual([removed.statusCode, lake.stateOf(removed)], [202, 'DELETING'])
  assert.equal(Object(await counts(lake.on)).copies, 1, 'the copy waits for the start')

  await lake.on.hub.lakeRuns.idle()
  await readUntilGone(lake)
  assert.deepEqual(await counts(lake.on), GONE)
})
