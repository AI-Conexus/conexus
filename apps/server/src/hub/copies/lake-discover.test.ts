import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeRunId } from '@conexus/hub-api'
import { CompanyId, ConnectionId } from '@conexus/hub-api'
import { testAws } from '../../platform/test-aws.ts'
import { awsServer } from '../../platform/test-aws-server.ts'
import { fakeBridges } from '../../platform/test-cloudflare-bridges.ts'
import { NAMES, PASSWORD_SENTINEL } from '../connectors/test-database-connections.ts'
import type { Discovered, DiscoveryEnd } from '../connectors/public.ts'
import { ANA_OWNER, call, hubWithLog, personOn, post } from '../identity/test-hub.ts'
import { codeOf, plantCompany } from '../identity/test-library.ts'
import { companyScope } from './lake-close.ts'
import { plantLake, sentOf } from './test-lake-run.ts'

const TABLES: readonly Discovered[] = [
  { schema: 'public', table: 'vendas', source: 'public-vendas', key: ['id'] },
  { schema: 'public', table: 'Itens Pedido', source: null, key: [] },
]

async function discovering(t: Parameters<typeof awsServer>[0]) {
  const aws = await awsServer(t)
  const cloudflare = await fakeBridges(t)
  const hub = await hubWithLog(
    t,
    (config) => ({ ...config, aws: testAws(aws.endpoint.href, aws.credentialsFile) }),
    { outside: () => ({ bridges: cloudflare.bridges }), lookup4: async (host) => NAMES[host] ?? [] },
  )
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id))
  await plantLake(hub, companyId, hub.config.aws)
  const base = `/api/companies/${companyId}/connections`
  const made = await post(hub, ana, base, {
    connector: 'postgresql',
    name: 'Banco',
    reach: 'CLOUDFLARE',
    credential: { host: '10.0.0.5', port: '5432', database: 'vendas', user: 'leitor', password: PASSWORD_SENTINEL },
  })
  assert.equal(made.statusCode, 201, made.body)
  const id = ConnectionId.parse(Object(made.json()).connection.id)
  const discover = () => post(hub, ana, `${base}/${id}/discover`, {})
  const rows = (statement: string, values: unknown[] = []) => hub.test.asOwner(statement, values)
  const rounds = () =>
    rows('select id, discovery, code, outcome from copies.lake_run where connection_id = $1 order by started_at', [id])
  async function detail() {
    const read = await call(hub, ana, 'GET', `${base}/${id}`)
    return Object(read.json()).connection
  }
  async function started() {
    const answer = await discover()
    assert.equal(answer.statusCode, 202, answer.body)
    const all = await rounds()
    return Object(all.at(-1)).id as LakeRunId
  }
  function ended(run: LakeRunId, end: DiscoveryEnd) {
    return hub.lakeRuns.closeLakeRun(companyScope(companyId), {
      run,
      end: end.kind === 'COMPLETE' ? { kind: 'COMPLETE' } : { kind: 'ERROR', code: end.code },
      tables: [],
      ...(end.kind === 'COMPLETE' ? { discovered: end.tables } : {}),
      cause: 'RESULT',
    })
  }
  return { hub, aws, ana, base, id, discover, rows, rounds, detail, started, ended, companyId }
}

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
    { source: 'public-vendas', label: 'public.vendas', copyable: true, key: ['id'] },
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
  assert.deepEqual(connection.database.discovery, { kind: 'FAILED', code: 'COPY_SOURCE_BRIDGE_OFFLINE' })
  assert.equal((await on.rounds()).length, 1)
})

test('uma descoberta de antes de "Conectar de novo" não grava nada', async (t) => {
  const on = await discovering(t)
  const run = await on.started()
  const sent = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/credential`, {
    reach: 'CLOUDFLARE',
    credential: { host: '10.0.0.5', port: '5432', database: 'vendas', user: 'leitor', password: 'outra' },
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
