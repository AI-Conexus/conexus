import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { call } from '../../../testing/test-hub.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  NOTAS_E_PARCEIROS,
  PARCEIROS,
  PRODUTOS,
  runsOf,
  wholeOf,
} from './test-lake-copy.ts'

const HELD = ['raw', 'bronze', 'silver'].map((area) => `${area}/sankhya__parceiros`)

/** A copy read once, its tables in the lake. */
async function copied(t: Parameters<typeof lakeCopyOn>[0]) {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY }))
  await finished(on, connection, NOTAS_E_PARCEIROS)
  on.aws.seedTables(...HELD)
  return { on, connection }
}

type Copied = Awaited<ReturnType<typeof copied>>

/** "Conectar de novo" with the double's key changed by `change`, and the answer when one is given. */
async function save(
  { on, connection }: Copied,
  change: Readonly<Record<string, string>>,
  sameAccount?: boolean,
) {
  const url = `${on.base}/${connection}/credential`
  const credential = { ...on.fake.credential, ...change }
  return call(on.hub, on.ana, 'PUT', url, {
    credential,
    ...(sameAccount === undefined ? {} : { sameAccount }),
  })
}

async function round({ on, connection }: Copied) {
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const [last] = (await runsOf(on, connection)).slice(-1)
  return last
}

function held({ on }: Copied) {
  return [...on.aws.tables()].sort()
}

/** The double takes one key, so another account is told on the copy's side: its rows are of one the login is not. */
function ofAnotherAccount({ on }: Copied) {
  return on.hub.test.asOwner(`update copies.lake_copy set copied_account = 'outra'`)
}

test('uma chave que não é a da conta copiada pede a resposta, e nada é gravado sem ela', async (t) => {
  const copy = await copied(t)

  const asked = await save(copy, { clientId: 'outra' })

  assert.deepEqual([asked.statusCode, codeOf(asked)], [409, 'CONNECTION_ACCOUNT_UNKNOWN'])
  await finished(copy.on, copy.connection, NOTAS_E_PARCEIROS)
  assert.deepEqual(held(copy), [...HELD].sort())
})

test('outra conta: as tabelas saem e a rodada seguinte lê tudo do começo', async (t) => {
  const copy = await copied(t)
  await ofAnotherAccount(copy)
  assert.equal((await save(copy, {}, false)).statusCode, 200)

  const last = await round(copy)

  assert.deepEqual(held(copy), [])
  const whole = wholeOf(copy.on, last?.id)
  assert.deepEqual([whole.sankhya__notas, whole.sankhya__parceiros], [true, true])
  assert.equal((await runsOf(copy.on, copy.connection)).length, 2, 'the history stays')
})

test('a mesma conta, respondido pela pessoa: nada sai e nada recomeça', async (t) => {
  const copy = await copied(t)
  await ofAnotherAccount(copy)
  assert.equal((await save(copy, {}, true)).statusCode, 200)

  const last = await round(copy)

  assert.deepEqual(held(copy), [...HELD].sort())
  assert.equal(wholeOf(copy.on, last?.id).sankhya__parceiros, false)
  assert.deepEqual(
    await copy.on.rows(`select answered_same, answered_by = $1 as by_ana from copies.lake_copy`, [
      copy.on.ana.id,
    ]),
    [{ answered_same: true, by_ana: true }],
  )
})

test('só o segredo novo não pergunta nem apaga', async (t) => {
  const copy = await copied(t)
  assert.equal((await save(copy, { clientSecret: 'segredo-novo' })).statusCode, 200)

  await round(copy)

  assert.deepEqual(held(copy), [...HELD].sort())
  assert.deepEqual(
    await copy.on.rows(`select copied_account, answered_same from copies.lake_copy`),
    [{ copied_account: null, answered_same: null }],
  )
})

test('com a chave errada as linhas ficam, e voltar à conta copiada não apaga nada', async (t) => {
  const copy = await copied(t)
  assert.equal((await save(copy, { clientId: 'errado' }, false)).statusCode, 200)

  const refused = await round(copy)

  const ended = await copy.on.rows(`select outcome, code from copies.lake_run where id = $1`, [
    refused?.id,
  ])
  assert.deepEqual(ended, [{ outcome: 'ERROR', code: 'COPY_SOURCE_NEEDS_REAUTH' }])
  assert.deepEqual(held(copy), [...HELD].sort())

  assert.equal((await save(copy, {})).statusCode, 200)
  const back = await round(copy)
  assert.deepEqual(held(copy), [...HELD].sort())
  assert.equal(wholeOf(copy.on, back?.id).sankhya__parceiros, false)
})

test('a rodada só das tabelas novas, com a cópia a recomeçar, lê todas do começo', async (t) => {
  const copy = await copied(t)
  await ofAnotherAccount(copy)

  const saved = await copy.on.put(copy.connection, {
    tables: [NOTAS, EXCLUIDAS, PARCEIROS, PRODUTOS],
    ...DAILY,
  })
  assert.equal(saved.statusCode, 200, saved.body)
  await copy.on.hub.lakeRuns.idle()

  const [last] = (await runsOf(copy.on, copy.connection)).slice(-1)
  assert.deepEqual(
    Object.values(wholeOf(copy.on, last?.id)).filter((whole) => !whole),
    [],
  )
  assert.ok('sankhya__produtos' in wholeOf(copy.on, last?.id))
})

test('a conta muda com a rodada esperando: ela não lê por cima das linhas antigas', async (t) => {
  const copy = await copied(t)
  copy.on.fake.switches.delayMilliseconds = 500

  assert.equal((await copy.on.run(copy.connection)).statusCode, 202)
  await ofAnotherAccount(copy)
  await copy.on.hub.lakeRuns.idle()

  const [last] = (await runsOf(copy.on, copy.connection)).slice(-1)
  const ended = await copy.on.rows(`select outcome from copies.lake_run where id = $1`, [last?.id])
  assert.deepEqual(ended, [{ outcome: 'INTERRUPTED' }])
  assert.deepEqual(held(copy), [...HELD].sort())
})

test('enquanto a cópia deve recomeçar, a conta já respondida não é perguntada de novo', async (t) => {
  const copy = await copied(t)
  await ofAnotherAccount(copy)
  assert.equal((await save(copy, { clientSecret: 'errado' }, false)).statusCode, 200)

  const corrected = await save(copy, {})

  assert.equal(corrected.statusCode, 200, corrected.body)
  await round(copy)
  assert.deepEqual(held(copy), [])
})

test('a resposta sobre uma cópia que já passou não vale para a seguinte', async (t) => {
  const copy = await copied(t)
  await ofAnotherAccount(copy)
  assert.equal((await save(copy, {}, true)).statusCode, 200)
  await round(copy)
  await ofAnotherAccount(copy)

  const asked = await save(copy, {})

  assert.deepEqual([asked.statusCode, codeOf(asked)], [409, 'CONNECTION_ACCOUNT_UNKNOWN'])
})
