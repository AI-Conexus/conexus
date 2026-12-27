import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SourceTableId } from '@conexus/contracts'
import type { Discovered } from '../../modules/connectors/index.ts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { call } from '../../testing/test-hub.ts'
import { discovering } from './test-lake-database.ts'
import { sentOf } from './test-lake-run.ts'

const TABLES: readonly Discovered[] = [
  { schema: 'public', table: 'vendas', source: SourceTableId.parse('public__vendas'), key: ['id'] },
  { schema: 'public', table: 'Itens Pedido', source: null, key: [] },
]

test('a ligação pela ponte nasce sem leitura, e Testar começa a descoberta com o login e a ponte', async (t) => {
  const on = await discovering(t)
  assert.deepEqual(await on.rounds(), [])
  const run = await on.started()
  await on.hub.lakeRuns.idle()
  const [sent] = sentOf(on, run)
  assert.ok(sent, 'the task was asked for')
  assert.equal((await on.detail()).database.discovery.kind, 'RUNNING')
  assert.equal(codeOf(await on.discover()), 'COPY_RUN_OPEN')
})

test('a descoberta que termina grava as tabelas, até as de nome fora do padrão, e a ligação fica ativa', async (t) => {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: TABLES })
  const found = await on.rows(
    'select source, label, copyable, key from connectors.discovered_table where connection_id = $1 order by label',
    [on.id],
  )
  assert.deepEqual(found, [
    { source: '["public","Itens Pedido"]', label: 'public.Itens Pedido', copyable: false, key: [] },
    { source: 'public__vendas', label: 'public.vendas', copyable: true, key: ['id'] },
  ])
  const connection = await on.detail()
  assert.equal(connection.state, 'ACTIVE')
  assert.equal(connection.database.discovery.kind, 'IDLE')
})

test('a descoberta que falha diz o código e não é tentada de novo sozinha', async (t) => {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'ERROR', code: 'COPY_SOURCE_BRIDGE_OFFLINE' })
  const connection = await on.detail()
  assert.equal(connection.state, 'NEW')
  assert.deepEqual(connection.database.discovery, {
    kind: 'FAILED',
    code: 'COPY_SOURCE_BRIDGE_OFFLINE',
  })
  assert.equal((await on.rounds()).length, 1)
})

test('a descoberta que volta com o login recusado marca o banco para reconectar', async (t) => {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: TABLES })
  await on.ended(await on.started(), { kind: 'ERROR', code: 'COPY_SOURCE_NEEDS_REAUTH' })
  assert.equal((await on.detail()).state, 'NEEDS_REAUTH')
})

test('uma descoberta de antes de "Conectar de novo" não grava nada', async (t) => {
  const on = await discovering(t)
  const run = await on.started()
  const sent = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    reach: 'CLOUDFLARE',
    credential: {
      host: '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: 'outra',
    },
  })
  assert.equal(sent.statusCode, 200, sent.body)
  await on.ended(run, { kind: 'COMPLETE', tables: TABLES })
  assert.deepEqual(await on.rows('select * from connectors.discovered_table'), [])
  assert.equal((await on.detail()).state, 'NEW')
})

test('a descoberta não aparece nas rodadas da cópia', async (t) => {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: TABLES })
  const listed = await call(on.hub, on.ana, 'GET', `${on.base}/${on.id}/copy/runs`)
  assert.equal(listed.body.includes((await on.rounds()).map((row) => Object(row).id).join()), false)
})

test('ligar pela internet já começa a descoberta', async (t) => {
  const on = await discovering(t, 'DIRECT')
  const rounds = await on.rows(
    'select discovery, retryable from copies.lake_run where connection_id = $1',
    [on.id],
  )
  assert.deepEqual(rounds, [{ discovery: true, retryable: false }])
})

test('um banco com mais tabelas do que um comando leva grava todas', async (t) => {
  const on = await discovering(t)
  const many = Array.from({ length: 11_000 }, (_, at) => ({
    schema: 'public',
    table: `t${at}`,
    source: SourceTableId.parse(`public__t${at}`),
    key: ['id'],
  }))
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: many })
  const counted = await on.rows('select count(*)::int as total from connectors.discovered_table')
  assert.deepEqual(counted, [{ total: 11_000 }])
  assert.equal((await on.detail()).state, 'ACTIVE')
})

test('apagar a ligação apaga as tabelas descobertas', async (t) => {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: TABLES })
  const deleted = await call(on.hub, on.ana, 'DELETE', `${on.base}/${on.id}`)
  assert.equal(deleted.statusCode, 200, deleted.body)
  assert.deepEqual(await on.rows('select * from connectors.discovered_table'), [])
})

test('depois de "Conectar de novo", o erro do login antigo não aparece', async (t) => {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'ERROR', code: 'COPY_SOURCE_BRIDGE_OFFLINE' })
  const sent = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    reach: 'CLOUDFLARE',
    credential: {
      host: '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: 'outra',
    },
  })
  assert.equal(sent.statusCode, 200, sent.body)
  // The reading of the new login, started by the save itself (card #2424).
  assert.deepEqual((await on.detail()).database.discovery, { kind: 'RUNNING' })
})
