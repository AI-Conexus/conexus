import assert from 'node:assert/strict'
import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import pg from 'pg'
import { call } from '../../../testing/test-hub.ts'
import { treatmentOn } from '../transformation/test-treatment.ts'

// What one reading of each screen of Dados costs the database (#1755): bytes it answers, which the
// plan's transfer counts, and statements asked of it. The volume is near the test Hub's on 2026-12:
// without it a limit holds nothing.

/**
 * Every byte the database sends and every statement asked of it by the work `asked` runs, and by
 * nothing else: the Hub's background work shares the process and the pools.
 */
function metered(t: TestContext) {
  let bytes = 0
  let trips = 0
  const asking = new AsyncLocalStorage<true>()
  /** Whose answer each connection is receiving: it asks one statement at a time. */
  const answering = new Map<pg.Client, boolean>()
  const query = pg.Client.prototype.query
  t.mock.method(pg.Client.prototype, 'query', function (this: pg.Client, ...args: unknown[]) {
    if (!answering.has(this)) {
      Object(this).connection.stream.on('data', (chunk: Buffer) => {
        if (answering.get(this) === true) bytes += chunk.length
      })
    }
    const asked = asking.getStore() === true
    answering.set(this, asked)
    if (asked) trips += 1
    return Reflect.apply(query, this, args)
  })
  // A pool with no free connection calls back in the context of whoever releases one.
  const connect = pg.Pool.prototype.connect
  t.mock.method(pg.Pool.prototype, 'connect', function (this: pg.Pool, ...args: (() => void)[]) {
    const bound = args.map((done) => AsyncResource.bind(done))
    return Reflect.apply(connect, this, bound)
  })
  return async function asked<T>(work: () => PromiseLike<T>) {
    bytes = 0
    trips = 0
    // Awaited inside: `inject` sends the request only when its answer is awaited.
    const answer = await asking.run(true, async () => await work())
    return { answer, bytes, trips }
  }
}

/** A company as large as the test Hub's: wide tables, a wide dictionary and a history of rounds. */
async function screensOn(t: TestContext) {
  const on = await treatmentOn(t)
  await on.copyEnded()
  await on.rows(
    `insert into copies.lake_table select (jsonb_populate_record(t, jsonb_build_object(
       'id', gen_random_uuid(), 'name', t.name || '_' || g, 'source_table', t.source_table || g,
       'silver_name', null))).*
     from copies.lake_table t, generate_series(1, 9) g limit 26`,
  )
  // The test Hub's volume on 2026-12: 29 copied tables with 149 KB of columns, and a kept
  // dictionary of 88 tables with 325 KB.
  const columns = `(select jsonb_agg(jsonb_build_object('name', 'coluna_' || g, 'type', 'text',
    'description', 'Uma coluna do sistema, com a sua descrição')) from generate_series(1, $1::int) g)`
  await on.rows(`update copies.lake_table set columns = ${columns}`, [50])
  await on.rows('delete from connectors.discovered_table where connection_id = $1', [on.connection])
  await on.rows(
    `insert into connectors.discovered_table
       (connection_id, company_id, source, label, copyable, key, columns, read_at)
     select t.connection_id, t.company_id, t.source_table || '_' || g, t.name, true, '{id}',
       ${columns}, now()
     from copies.lake_table t, generate_series(0, 3) g
     where t.connection_id = $2 limit 88`,
    [34, on.connection],
  )
  await on.rows(
    `update copies.lake_run set cpu_allocated = 2, memory_allocated_mib = 4096, cpu_peak = 1,
       memory_peak_mib = 900, machine_samples = jsonb_build_object('everySeconds', 5, 'samples',
         (select jsonb_agg(jsonb_build_array(0.75, 800 + i)) from generate_series(1, 30) i))
     where ended_at is not null`,
  )
  await on.rows(
    `insert into copies.lake_run select (jsonb_populate_record(r, jsonb_build_object(
       'id', gen_random_uuid(), 'started_at', r.started_at - g * interval '1 hour'))).*
     from copies.lake_run r, generate_series(1, 34) g where r.ended_at is not null`,
  )
  const [volume] = await on.rows(
    `select (select sum(octet_length(columns::text)) from copies.lake_table)::int copied,
       (select sum(octet_length(columns::text)) from connectors.discovered_table)::int dictionary`,
  )
  assert.ok(Number(volume?.copied) > 100_000 && Number(volume?.dictionary) > 200_000, 'the volume')
  const asked = metered(t)
  async function read(path: string) {
    const url = `/api/companies/${on.companyId}/${path}`
    const { answer, ...spent } = await asked(() => call(on.hub, on.ana, 'GET', url))
    assert.equal(answer.statusCode, 200, answer.body)
    return spent
  }
  return { ...on, read }
}

/** The reads one opening of a screen makes, again at each poll, within the screen's limit. */
async function within(
  t: TestContext,
  read: Awaited<ReturnType<typeof screensOn>>['read'],
  limit: Readonly<{ kb: number; trips: number }>,
  paths: readonly string[],
) {
  const total = { bytes: 0, trips: 0 }
  for (const path of paths) {
    const spent = await read(path)
    total.bytes += spent.bytes
    total.trips += spent.trips
    t.diagnostic(`${path}: ${Math.round(spent.bytes / 1_000)} KB, ${spent.trips} statements`)
  }
  t.diagnostic(`screen: ${total.bytes} bytes, ${total.trips} statements`)
  assert.ok(total.bytes <= limit.kb * 1_000, `the screen takes ${total.bytes} bytes`)
  assert.ok(total.trips <= limit.trips, `the screen asks ${total.trips} statements`)
}

test('a tela Dados cabe no limite de bytes e de idas ao banco', async (t) => {
  const on = await screensOn(t)
  await within(t, on.read, { kb: 60, trips: 72 }, ['lake-catalog', 'data/treated', 'notifications'])
})

// Its list of copied tables answers every table with its columns, which is 170 KB of the limit.
test('a página de uma tabela cabe no limite de bytes e de idas ao banco', async (t) => {
  const on = await screensOn(t)
  const [table] = await on.rows(`select id from copies.lake_table where name = 'sankhya__notas'`)
  await within(t, on.read, { kb: 220, trips: 85 }, [
    'lake-layers/bronze/tables/sankhya__notas',
    'lake-tables',
    `lake-tables/${String(table?.id)}/runs`,
    'data/treated',
  ])
})

test('a página de uma Fonte cabe no limite de bytes e de idas ao banco', async (t) => {
  const on = await screensOn(t)
  await within(t, on.read, { kb: 75, trips: 76 }, [
    `connections/${on.connection}/lake-tables`,
    `connections/${on.connection}/lake-copy/runs`,
  ])
})
