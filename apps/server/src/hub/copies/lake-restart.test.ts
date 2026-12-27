import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call } from '../identity/test-hub.ts'
import {
  DAILY,
  finished,
  lakeCopyOn,
  NOTAS,
  NOTAS_E_PARCEIROS,
  PARCEIROS,
  runsOf,
  wholeOf,
} from './test-lake-copy.ts'

const HELD = ['raw', 'bronze', 'silver'].map((area) => `${area}/sankhya__parceiros`)

/** A copy read once, its tables in the lake, and "Conectar de novo" with the keys changed by `change`. */
async function reconnected(
  t: Parameters<typeof lakeCopyOn>[0],
  change: Readonly<Record<string, string>>,
) {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY }))
  await finished(on, connection, NOTAS_E_PARCEIROS)
  on.aws.seedTables(...HELD)
  // The double takes one key, so the other account is left again before the round that reads.
  for (const credential of [{ ...on.fake.credential, ...change }, on.fake.credential]) {
    const url = `${on.base}/${connection}/credential`
    const answered = await call(on.hub, on.ana, 'PUT', url, { credential })
    assert.equal(answered.statusCode, 200, answered.body)
  }
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const [round] = (await runsOf(on, connection)).slice(-1)
  return { on, whole: wholeOf(on, round?.id), history: (await runsOf(on, connection)).length }
}

test('conectar de novo com outra conta esvazia as tabelas e a rodada seguinte lê tudo do começo', async (t) => {
  const { on, whole, history } = await reconnected(t, { clientId: 'outra-conta' })

  assert.deepEqual(on.aws.tables(), [])
  assert.deepEqual([whole.sankhya__notas, whole.sankhya__parceiros], [true, true])
  assert.equal(history, 2)
})

test('conectar de novo na mesma conta, só com o segredo novo, não apaga nem recomeça nada', async (t) => {
  const { on, whole } = await reconnected(t, { clientSecret: 'segredo-novo' })

  assert.deepEqual([...on.aws.tables()].sort(), [...HELD].sort())
  assert.equal(whole.sankhya__parceiros, false)
})
