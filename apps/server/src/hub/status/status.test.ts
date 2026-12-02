import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Version } from '@conexus/hub-api'
import { createHub, subjectsOf } from '../../main.ts'
import { testAppPorts } from '../../platform/test-app-ports.ts'
import {
  createTestDatabase,
  serveEnvironment,
  silent,
  testConfig,
  unreachableDatabase,
  unreachableDatabaseUrl,
} from '../../platform/test-database.ts'
import { spawnHub } from '../../platform/test-hub-process.ts'
import { testMail } from '../../platform/test-mail.ts'
import { testMastraPool } from '../../platform/test-mastra-database.ts'
import { createIdentity } from '../identity/public.ts'
import { createStatus } from './public.ts'

const VERSION = Version.parse('v0.1.0')

async function hubOn(t: Parameters<typeof createTestDatabase>[0]) {
  const test = await createTestDatabase(t)
  const status = createStatus({ version: VERSION, database: test.database })
  const config = testConfig(test.runtimeUrl)
  const sendMail = testMail(config)
  const identity = createIdentity({
    database: test.database,
    config,
    log: silent,
    sendMail,
  })
  const {
    projects,
    operations,
    lakes,
    apps,
    modelAccounts,
    conversations,
    releaseConversations,
    notifications,
    connectors,
    dataReads,
    lakeCopies,
    network,
    treatment,
    audit,
    dataGrants,
  } = subjectsOf({
    mastraPool: test.mastraPool,
    database: test.database,
    config,
    identity,
    sendMail,
    ...testAppPorts(config),
    log: silent,
  })
  const app = await createHub(config, {
    status,
    identity,
    operations,
    lakes,
    projects,
    apps,
    modelAccounts,
    conversations,
    releaseConversations,
    notifications,
    connectors,
    dataReads,
    lakeCopies,
    network,
    treatment,
    audit,
    dataGrants,
  })
  t.after(() => app.close())
  return { app, status, test }
}

const STATUS = { method: 'GET', url: '/api/status' } as const
const NONE = { state: 'NONE' }

test('sem início gravado, os dois inícios são NONE', async (t) => {
  const { app } = await hubOn(t)
  const response = await app.inject(STATUS)
  assert.equal(response.statusCode, 200)
  assert.equal(
    response.body,
    '{"version":"v0.1.0","lastStart":{"state":"NONE"},"previousStart":{"state":"NONE"}}',
  )
})

test('um início gravado, o anterior é NONE', async (t) => {
  const { app, test } = await hubOn(t)
  await test.asOwner(
    "insert into hub.starts (version, started_at) values ('v0.1.0', '2026-10-14T17:02:00Z')",
  )
  const response = await app.inject(STATUS)
  assert.deepEqual(response.json(), {
    version: 'v0.1.0',
    lastStart: { state: 'RECORDED', version: 'v0.1.0', startedAt: '2026-10-14T17:02:00.000Z' },
    previousStart: NONE,
  })
})

test('os dois últimos inícios, o mais novo primeiro', async (t) => {
  const { app, test } = await hubOn(t)
  await test.asOwner(`insert into hub.starts (version, started_at) values
    ('v0.1.0', '2026-10-14T16:00:00Z'), ('v0.1.1', '2026-10-14T17:02:00Z'), ('v0.2.0', '2026-10-14T18:10:00Z')`)
  const response = await app.inject(STATUS)
  assert.equal(
    response.body,
    JSON.stringify({
      version: 'v0.1.0',
      lastStart: { state: 'RECORDED', version: 'v0.2.0', startedAt: '2026-10-14T18:10:00.000Z' },
      previousStart: {
        state: 'RECORDED',
        version: 'v0.1.1',
        startedAt: '2026-10-14T17:02:00.000Z',
      },
    }),
  )
})

test('recordStart grava a versão do git describe, e o banco recusa as mesmas que o contrato', async (t) => {
  const long = Version.parse('v0.24.138-3-g8e9b32c69')
  const database = await createTestDatabase(t)
  const status = createStatus({ version: long, database: database.database })
  await status.recordStart()
  const { lastStart } = await status.read()
  assert.ok(lastStart.state === 'RECORDED')
  assert.equal(lastStart.version, long)
  for (const version of ['v0.24.138', long]) {
    await database.asOwner('insert into hub.starts (version) values ($1)', [version])
  }
  for (const version of [
    'v0.24',
    '0.24.138-1-gabc1234',
    'v0.24.138-teste',
    'v0.24.138-3-gabc123',
    'v0.24.138--gabc1234',
    `v0.24.138-3-g${'a'.repeat(41)}`,
  ]) {
    await assert.rejects(
      database.asOwner('insert into hub.starts (version) values ($1)', [version]),
      /starts_version_format/,
      version,
    )
  }
})

test('recordStart grava a versão que roda, e o último início passa a ser ele', async (t) => {
  const { app, status } = await hubOn(t)
  await status.recordStart()
  const body = (await app.inject(STATUS)).json()
  assert.equal(body.lastStart.state, 'RECORDED')
  assert.equal(body.lastStart.version, 'v0.1.0')
  assert.match(body.lastStart.startedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  assert.deepEqual(body.previousStart, NONE)
  await status.recordStart()
  assert.equal((await app.inject(STATUS)).json().previousStart.state, 'RECORDED')
})

async function hubWithoutDatabase(t: Parameters<typeof unreachableDatabase>[0]) {
  const database = await unreachableDatabase(t)
  const status = createStatus({ version: VERSION, database })
  const config = testConfig(await unreachableDatabaseUrl())
  const sendMail = testMail(config)
  const identity = createIdentity({ database, config, log: silent, sendMail })
  const {
    projects,
    operations,
    lakes,
    apps,
    modelAccounts,
    conversations,
    releaseConversations,
    notifications,
    connectors,
    dataReads,
    lakeCopies,
    network,
    treatment,
    audit,
    dataGrants,
  } = subjectsOf({
    mastraPool: testMastraPool(t, config),
    database,
    config,
    identity,
    sendMail,
    ...testAppPorts(config),
    log: silent,
  })
  const app = await createHub(config, {
    status,
    identity,
    operations,
    lakes,
    projects,
    apps,
    modelAccounts,
    conversations,
    releaseConversations,
    notifications,
    connectors,
    dataReads,
    lakeCopies,
    network,
    treatment,
    audit,
    dataGrants,
  })
  t.after(() => app.close())
  return app
}

test('com o banco fora, /api/status responde 503 e /api/health continua 200', async (t) => {
  const app = await hubWithoutDatabase(t)
  const response = await app.inject(STATUS)
  assert.equal(response.statusCode, 503)
  assert.match(String(response.headers['content-type']), /^application\/problem\+json/)
  const { traceId, ...problem } = response.json()
  assert.match(traceId, /^[0-9a-f-]{36}$/)
  assert.deepEqual(problem, {
    type: 'urn:conexus:problem:DATABASE_UNAVAILABLE',
    title: 'O banco do Conexus não respondeu.',
    status: 503,
    code: 'DATABASE_UNAVAILABLE',
  })
  const health = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(health.statusCode, 200)
})

test('uma linha fora do contrato é recusada na leitura, sem o valor no log', async (t) => {
  const { app, test } = await hubOn(t)
  await test.asOwner('alter table hub.starts drop constraint starts_version_format')
  await test.asOwner("insert into hub.starts (version) values ('PLANTED-not-a-version')")
  const response = await app.inject(STATUS)
  assert.equal(response.statusCode, 500)
  assert.equal(response.json().code, 'INTERNAL_UNEXPECTED')
  assert.doesNotMatch(response.body, /PLANTED/)
  const { port, lines, stop } = await spawnHub(t, serveEnvironment(t, test.runtimeUrl))
  const live = await fetch(`http://127.0.0.1:${port}/api/status`)
  assert.equal(live.status, 500)
  await stop()
  const output = JSON.stringify(lines)
  assert.match(output, /INTERNAL_UNEXPECTED/)
  assert.doesNotMatch(output, /PLANTED/)
})

test('o objeto é congelado', async (t) => {
  const { status } = await hubOn(t)
  assert.ok(Object.isFrozen(status))
})
