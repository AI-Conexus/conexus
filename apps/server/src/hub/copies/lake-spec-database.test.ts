import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SourceTableId } from '@conexus/hub-api'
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
  const read = async () => Object((await call(on.hub, on.ana, 'GET', lake)).json())
  function mark(sources: readonly string[]) {
    return call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, {
      tables: sources.map((source) => ({
        source,
        name: `postgresql__${source.replace('__', '_')}`,
      })),
      interval: '24h',
      startDate: null,
      fullRead: 'WEEKLY',
    })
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
  const long = (index: number) => `t${String(index).padStart(2, '0')}_${'a'.repeat(44)}`
  const many = Array.from({ length: 60 }, (_, index) => table(long(index), ['id']))
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: many })
  const marked = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, {
    tables: many.map((each) => ({ source: each.source, name: `postgresql__${each.table}` })),
    interval: '24h',
    startDate: null,
    fullRead: 'WEEKLY',
  })
  assert.equal(marked.statusCode, 200, marked.body)
  await on.hub.lakeRuns.idle()
  const round = Object((await on.rounds()).at(-1))
  assert.equal(round.outcome, 'ERROR', JSON.stringify(round))
  assert.equal(sentOf(on, round.id).length, 0)
})
