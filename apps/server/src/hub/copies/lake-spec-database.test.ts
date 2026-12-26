import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeRunId, LakeTableName, SourceTableId } from '@conexus/hub-api'
import { call, post } from '../identity/test-hub.ts'
import { discovering } from './test-lake-database.ts'
import { sentOf, specOf } from './test-lake-run.ts'

function table(name: string, key: readonly string[], source = `public__${name}`) {
  return { schema: 'public', table: name, source: SourceTableId.parse(source), key }
}
const VENDAS = table('vendas', ['id'])
const LOG = table('log', [])
const TABLES = [VENDAS, LOG, { schema: 'public', table: 'Itens Pedido', source: null, key: [] }]

async function discovered(t: Parameters<typeof discovering>[0]) {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: TABLES })
  const lake = `${on.base}/${on.id}/lake-tables`
  async function read() {
    return Object((await call(on.hub, on.ana, 'GET', lake)).json())
  }
  async function mark(sources: readonly string[]) {
    const { saved } = await read()
    const set = {
      tables: sources.map((source) => ({
        source,
        name: `postgresql__${source.replace('__', '_')}`,
      })),
      interval: '24h',
      startDate: null,
      fullRead: 'WEEKLY',
    }
    return call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, { from: saved, set })
  }
  async function finish() {
    await on.rows(
      `update copies.lake_run set ended_at = now(), outcome = 'COMPLETE', parameter_left = false where ended_at is null`,
    )
  }
  return { ...on, read, mark, finish }
}

test('a aba de um banco lista as descobertas, com o nome sugerido, a sem chave dita e a fora do padrão à parte', async (t) => {
  const on = await discovered(t)
  const view = await on.read()
  assert.equal(view.interval, null)
  assert.deepEqual(view.uncopyable, ['public.Itens Pedido'])
  assert.deepEqual(
    view.tables.map((table: Record<string, Record<string, unknown>>) => [
      table.source,
      table.copy?.suggested,
      table.keyless ?? false,
    ]),
    [
      ['public__log', 'postgresql__public_log', true],
      ['public__vendas', 'postgresql__public_vendas', false],
    ],
  )
})

test('rodar um banco manda a fonte, o alcance, o login e as tabelas; nada mais do kit', async (t) => {
  const on = await discovered(t)
  const marked = await on.mark(['public__vendas'])
  assert.equal(marked.statusCode, 200, marked.body)
  await on.hub.lakeRuns.idle()
  const round = Object((await on.rounds()).at(-1))
  assert.equal(round.discovery, false)
  const [sent] = sentOf(on, round.id)
  assert.ok(sent, 'the task was asked for')
  const spec = specOf(on, round.id)
  const source = 'source' in spec ? spec.source : undefined
  assert.deepEqual([source?.kind, spec.account, 'discover' in spec], ['DATABASE', null, false])
  assert.equal(spec.credential.password, on.password)
  assert.deepEqual(
    spec.tables.map((table) => [table.source, table.name]),
    [['public__vendas', 'postgresql__public_vendas']],
  )
})

test('a aba de um banco conta as colunas que a cópia escreveu, e a rodada seguinte as guarda', async (t) => {
  const on = await discovered(t)
  assert.equal((await on.mark(['public__vendas'])).statusCode, 200)
  await on.hub.lakeRuns.idle()
  async function counted() {
    return (await on.read()).tables.map((table: { dictionary: object }) => table.dictionary)
  }
  assert.deepEqual(await counted(), [
    { kind: 'FOUND', columns: 0 },
    { kind: 'FOUND', columns: 0 },
  ])
  const run = LakeRunId.parse(Object((await on.rounds()).at(-1)).id)
  await on.hub.lakeRuns.closeLakeRun(
    { kind: 'COMPANY', companyId: on.companyId, personId: null },
    {
      run,
      end: { kind: 'COMPLETE' },
      tables: [
        {
          name: LakeTableName.parse('postgresql__public_vendas'),
          ...{ read: 1, written: 1, rounded: 0, rows: 1, whole: true, applied: true },
          columns: [
            { name: 'id', type: 'bigint' },
            { name: 'valor', type: 'numeric' },
          ],
        },
      ],
      cause: 'RESULT',
    },
  )
  const expected = [
    { kind: 'FOUND', columns: 0 },
    { kind: 'FOUND', columns: 2 },
  ]
  assert.deepEqual(await counted(), expected)
  const again = await post(on.hub, on.ana, `${on.base}/${on.id}/lake-copy/run`, {})
  assert.equal(again.statusCode, 202, again.body)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(await counted(), expected)
})

test('uma tabela marcada que sumiu do banco aparece como faltando e não vai na rodada', async (t) => {
  const on = await discovered(t)
  await on.mark(['public__vendas', 'public__log'])
  await on.hub.lakeRuns.idle()
  await on.finish()
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: [LOG] })
  const again = await post(on.hub, on.ana, `${on.base}/${on.id}/lake-copy/run`, {})
  assert.equal(again.statusCode, 202, again.body)
  await on.hub.lakeRuns.idle()
  const round = Object((await on.rounds()).at(-1))
  assert.deepEqual(
    specOf(on, round.id).tables.map((table) => table.source),
    ['public__log'],
  )
  const list = await call(on.hub, on.ana, 'GET', `/api/companies/${on.companyId}/lake-tables`)
  assert.deepEqual(
    Object(list.json())
      .map((row: { source: string; missing: unknown }) => [row.source, row.missing])
      .sort(),
    [
      ['public__log', null],
      ['public__vendas', { kind: 'TABLE' }],
    ],
  )
  // It stays on the tab, so that saving with it still marked is taken.
  await on.finish()
  const kept = await on.mark(['public__vendas', 'public__log'])
  assert.equal(kept.statusCode, 200, kept.body)
})

test('marcar mais tabelas do que o spec leva recusa a rodada sem pedir tarefa', async (t) => {
  const on = await discovering(t)
  // The most a copy takes, with the longest names: past the 8 KB a task's parameter holds.
  const many = Array.from({ length: 60 }, (_, index) =>
    table(`t${String(index).padStart(2, '0')}_${'a'.repeat(44)}`, ['id']),
  )
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: many })
  const marked = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, {
    from: { tables: [], interval: null, startDate: null, fullRead: null },
    set: {
      tables: many.map((each) => ({ source: each.source, name: `postgresql__${each.table}` })),
      interval: '24h',
      startDate: null,
      fullRead: 'WEEKLY',
    },
  })
  assert.equal(marked.statusCode, 200, marked.body)
  await on.hub.lakeRuns.idle()
  const round = Object((await on.rounds()).at(-1))
  assert.equal(round.outcome, 'ERROR', JSON.stringify(round))
  assert.equal(sentOf(on, round.id).length, 0)
})

async function stateAndNotices(on: Awaited<ReturnType<typeof discovered>>) {
  const notices = await on.rows('select kind from notifications.notification')
  return { state: (await on.detail()).state, notices: notices.length }
}

/** A database that works, with one table marked and its first round running. */
async function copying(t: Parameters<typeof discovering>[0]) {
  const on = await discovered(t)
  assert.equal((await on.mark(['public__vendas'])).statusCode, 200)
  await on.hub.lakeRuns.idle()
  const run = LakeRunId.parse(Object((await on.rounds()).at(-1)).id)
  return { ...on, run }
}

// Card #2424: the tap says a refused database login with its own code.
test('a cópia ou a releitura do banco com o login recusado marca a ligação e avisa uma vez', async (t) => {
  const on = await copying(t)
  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  assert.deepEqual(await stateAndNotices(on), { state: 'NEEDS_REAUTH', notices: 1 })

  const tasks = on.aws.tasks().length
  const again = await post(on.hub, on.ana, `${on.base}/${on.id}/lake-copy/run`, {})
  assert.equal(again.statusCode, 202, again.body)
  await on.hub.lakeRuns.idle()
  assert.equal(Object((await on.rounds()).at(-1)).code, 'COPY_SOURCE_NEEDS_REAUTH')
  assert.equal(on.aws.tasks().length, tasks, 'a refused connection starts no task')

  await on.ended(await on.started(), { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  assert.deepEqual(await stateAndNotices(on), { state: 'NEEDS_REAUTH', notices: 1 })
})

test('no banco, a recusa da senha antiga e a queda de rede não mudam a ligação', async (t) => {
  const on = await copying(t)
  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_SOURCE_CONNECTION_DROPPED' })
  assert.deepEqual(await stateAndNotices(on), { state: 'ACTIVE', notices: 0 })

  const old = await on.started()
  const relinked = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    credential: {
      host: '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: 'outra',
    },
  })
  assert.equal(relinked.statusCode, 200, relinked.body)
  await on.ended(old, { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  assert.deepEqual(await stateAndNotices(on), { state: 'NEW', notices: 0 })
})

// Card #2424: through the bridge too, the new login is proved and the copy comes back by itself.
test('religar pela ponte começa a leitura que prova o login, e a cópia volta sozinha', async (t) => {
  const on = await copying(t)
  await on.ended(on.run, { kind: 'ERROR', code: 'COPY_SOURCE_LOGIN_REFUSED' })
  const before = (await on.rounds()).length

  const relinked = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    credential: {
      host: '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: 'outra',
    },
  })
  assert.equal(relinked.statusCode, 200, relinked.body)
  await on.hub.lakeRuns.idle()
  const proof = Object((await on.rounds()).at(-1))
  assert.deepEqual([(await on.rounds()).length, proof.discovery], [before + 1, true])

  await on.ended(LakeRunId.parse(proof.id), { kind: 'COMPLETE', tables: TABLES })
  await on.hub.lakeRuns.idle()
  const copy = Object((await on.rounds()).at(-1))
  assert.deepEqual([(await on.detail()).state, copy.discovery], ['ACTIVE', false])
  assert.equal((await on.rounds()).length, before + 2)
})
