import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { codeOf } from '../../platform/identity/test-library.ts'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import { call } from '../../testing/test-hub.ts'
import { until } from '../../testing/test-until.ts'
import type { LakeCopyOn } from '../lakehouse/ingestion/test-lake-copy.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  nextDueOf,
  PARCEIROS,
  runsOf,
} from '../lakehouse/ingestion/test-lake-copy.ts'
import { testOf } from './test-connections.ts'

const MANY = 300
const AREAS = ['raw', 'bronze', 'silver'] as const

type Options = NonNullable<Parameters<typeof lakeCopyOn>[1]>
type LakeTables = Parameters<NonNullable<Options['tables']>>[0]

/** The AWS tables port with a switch: the drop of the table that would be the `at`th one gets no answer. */
function failingDrop() {
  const dropped = new Set<string>()
  const fail = { at: Number.POSITIVE_INFINITY, slowMilliseconds: 0 }
  function wrap(real: LakeTables): LakeTables {
    return {
      ...real,
      drop: async (where, lake, table) => {
        dropped.add(table.name)
        if (fail.slowMilliseconds > 0) await setTimeout(fail.slowMilliseconds)
        if (dropped.size >= fail.at) return { kind: 'NO_ANSWER' }
        return real.drop(where, lake, table)
      },
    }
  }
  return { dropped, fail, wrap }
}

async function removingOn(t: TestContext) {
  const drops = failingDrop()
  const on = await lakeCopyOn(t, { tables: drops.wrap })
  return { on, drops }
}

/** A connection whose daily copy holds `total` tables, each in the lake's three areas. */
async function copied(on: LakeCopyOn, total: number) {
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])
  // The screen marks what the kit declares; a database has as many tables as its own.
  await on.rows(
    `insert into copies.lake_table (id, company_id, connection_id, source_table, name, label, columns)
     select gen_random_uuid(), company_id, connection_id, 'T' || n, 'sankhya__t' || n, 'T' || n, '[]'
       from copies.lake_copy, generate_series(1, $2::int - 2) n where connection_id = $1`,
    [connection, total],
  )
  const names = await on.rows(`select name from copies.lake_table where connection_id = $1`, [
    connection,
  ])
  assert.equal(names.length, total)
  for (const { name } of names) on.aws.seedTables(...AREAS.map((area) => `${area}/${String(name)}`))
  return connection
}

function unlink(on: LakeCopyOn, connection: string) {
  return call(on.hub, on.ana, 'DELETE', `${on.base}/${connection}`)
}

async function stateOf(on: LakeCopyOn, connection: string) {
  const read = await call(on.hub, on.ana, 'GET', `${on.base}/${connection}`)
  return read.statusCode === 404 ? 'GONE' : Object(read.json()).connection.state
}

async function tableRows(on: LakeCopyOn, connection: string) {
  const [row] = await on.rows(
    `select count(*)::int as n from copies.lake_table where connection_id = $1`,
    [connection],
  )
  return row?.n
}

/** A Desligar that stops at the first table, leaving the connection "Desligando". */
async function halfway(on: LakeCopyOn, drops: ReturnType<typeof failingDrop>, connection: string) {
  drops.fail.at = 1
  const refused = await unlink(on, connection)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  drops.fail.at = Number.POSITIVE_INFINITY
  drops.dropped.clear()
}

test('desligar uma ligação com 300 tabelas copiadas termina: ela some da lista e nenhuma tabela fica no lago', async (t) => {
  const { on } = await removingOn(t)
  const connection = await copied(on, MANY)
  const answered = await unlink(on, connection)
  assert.equal(answered.statusCode, 200, answered.body)
  assert.equal(await stateOf(on, connection), 'GONE')
  assert.deepEqual(Object((await call(on.hub, on.ana, 'GET', on.base)).json()).connections, [])
  assert.deepEqual(on.aws.tables(), [])
  assert.equal(await tableRows(on, connection), 0)
})

test('desligar que falha na tabela 150 fica "Desligando", guarda o que já saiu, e a repetição só apaga o que sobrou', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, MANY)
  drops.fail.at = 150

  const refused = await unlink(on, connection)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.equal(await stateOf(on, connection), 'REMOVING')
  assert.equal(await tableRows(on, connection), MANY - 149)
  assert.equal(on.aws.tables().length, (MANY - 149) * AREAS.length)

  drops.fail.at = Number.POSITIVE_INFINITY
  drops.dropped.clear()
  const again = await unlink(on, connection)
  assert.equal(again.statusCode, 200, again.body)
  assert.equal(drops.dropped.size, MANY - 149, 'only what was left')
  assert.equal(await stateOf(on, connection), 'GONE')
  assert.deepEqual(on.aws.tables(), [])
})

test('em "Desligando" a rodada agendada não abre tarefa e não recria tabela', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, 3)
  await halfway(on, drops, connection)
  const tasks = on.aws.tasks().length
  const rounds = (await runsOf(on, connection)).length
  const lake = on.aws.tables()
  await on.rows(`update copies.lake_copy set next_due_at = now() - interval '1 minute'`)

  await on.hub.lakeClock.wake()
  await on.hub.lakeRuns.idle()

  assert.equal((await runsOf(on, connection)).length, rounds)
  assert.equal(on.aws.tasks().length, tasks)
  assert.deepEqual(on.aws.tables(), lake)
  const next = await nextDueOf(on, connection)
  assert.ok(next !== null && next > new Date(), 'the hour passes without a round')
})

test('em "Desligando", Testar, Conectar de novo, Rodar agora e Salvar cópia recusam', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, 3)
  await halfway(on, drops, connection)
  const tasks = on.aws.tasks().length
  // The body a screen holds, built before the switch: building it reads the source.
  const body = await on.fromSaved(connection, { tables: [NOTAS], ...DAILY })
  // Counted down by the first read that reaches the provider.
  on.fake.switches.busyReads = 1

  const refused = [
    await testOf(on.hub, on.ana, on.base, connection),
    await call(on.hub, on.ana, 'PUT', `${on.base}/${connection}/credential`, {
      credential: on.fake.credential,
    }),
    await on.run(connection),
    await on.send(connection, body),
  ]
  assert.deepEqual(
    refused.map((each) => [each.statusCode, codeOf(each)]),
    Array.from({ length: 4 }, () => [409, 'CONNECTION_REMOVING']),
  )
  assert.equal(on.fake.switches.busyReads, 1, 'nothing reached the provider')
  assert.equal(on.aws.tasks().length, tasks)
  assert.equal(await stateOf(on, connection), 'REMOVING')
  assert.equal(await tableRows(on, connection), 3)
})

test('um salvar que já tinha entrado quando Desligar começa não marca tabela', async (t) => {
  const drops = failingDrop()
  const between: { desligar?: (() => Promise<void>) | undefined } = {}
  // The save asks for the stack inside its write, when it was already let in.
  const on = await lakeCopyOn(t, {
    tables: drops.wrap,
    stacks: (real) => ({
      ...real,
      status: async (where, stack) => {
        const desligar = between.desligar
        between.desligar = undefined
        await desligar?.()
        return real.status(where, stack)
      },
    }),
  })
  const connection = await copied(on, 3)
  const { saved } = on.viewOf(await on.get(connection))
  const body = await on.fromSaved(connection, { tables: [...saved.tables, PARCEIROS] })
  between.desligar = () => halfway(on, drops, connection)

  const refused = await on.send(connection, body)

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'CONNECTION_REMOVING'])
  assert.equal(await stateOf(on, connection), 'REMOVING')
  assert.equal(await tableRows(on, connection), 3)
})

test('Rodar agora recusa "Desligando" mesmo depois de a última tabela ter saído', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, 3)
  await halfway(on, drops, connection)
  await on.rows(`delete from copies.lake_table where connection_id = $1`, [connection])

  const refused = await on.run(connection)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'CONNECTION_REMOVING'])
})

test('um Testar começado antes de desligar, que termina depois, não muda o estado', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, 3)
  on.fake.switches.delayMilliseconds = 500
  const testing = testOf(on.hub, on.ana, on.base, connection)
  const answer = testing.then((response) => [response.statusCode, codeOf(response)])
  await setTimeout(150)

  await halfway(on, drops, connection)

  assert.deepEqual(await answer, [409, 'CONNECTION_REMOVING'])
  assert.equal(await stateOf(on, connection), 'REMOVING')
})

test('sem o lago da empresa, a rodada guardada não prende Desligar', async (t) => {
  const { on } = await removingOn(t)
  const connection = await copied(on, 3)
  // What a first save leaves when the company's lake is erased while it is being written.
  await on.rows(`update copies.lake_run set parameter_left = true where connection_id = $1`, [
    connection,
  ])
  await on.rows(`delete from lake.company_lake where company_id = $1`, [on.companyId])

  const answered = await unlink(on, connection)
  assert.equal(answered.statusCode, 200, answered.body)
  assert.equal(await stateOf(on, connection), 'GONE')
})

test('dois Desligar ao mesmo tempo terminam sem erro', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, 20)
  drops.fail.slowMilliseconds = 5

  const both = await Promise.all([unlink(on, connection), unlink(on, connection)])
  assert.deepEqual(
    both.map((each) => each.statusCode),
    [200, 200],
  )
  assert.equal(await stateOf(on, connection), 'GONE')
  assert.deepEqual(on.aws.tables(), [])
})

test('o navegador desiste no meio do desligamento e o servidor termina', async (t) => {
  const { on, drops } = await removingOn(t)
  const connection = await copied(on, 20)
  drops.fail.slowMilliseconds = 100
  await on.hub.app.listen({ port: 0, host: '127.0.0.1' })
  const [address] = on.hub.app.addresses()
  const browser = new AbortController()
  const request = fetch(`http://127.0.0.1:${address?.port}${on.base}/${connection}`, {
    method: 'DELETE',
    headers: { origin: TEST_ORIGIN, cookie: on.ana.cookie },
    signal: browser.signal,
  })
  const gaveUp = assert.rejects(request, { name: 'AbortError' })
  await until(() => drops.dropped.size > 0, 'the leave began to drop')
  browser.abort()
  await gaveUp
  assert.ok(drops.dropped.size < 20, 'the browser left before the end')

  await until(async () => (await stateOf(on, connection)) === 'GONE', 'the connection left')
  assert.deepEqual(on.aws.tables(), [])
})
