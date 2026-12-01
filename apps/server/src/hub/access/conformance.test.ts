import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { CatalogSystem } from '@conexus/hub-api'
import { APP_SESSION_HEADER, Catalog, ConnectionId, OperationId } from '@conexus/hub-api'
import { browser, frameHandoff, PEDIDOS_PREVIA, sessionOf } from '../apps/test-handoff.ts'
import { companyForVersions, folder, plantLakeTable, send } from '../apps/test-versions.ts'
import type { RolesWorld } from '../data/test-company.ts'
import { rolesWorld } from '../data/test-company.ts'
import { call } from '../identity/test-hub.ts'
import { changeRoleOf, memberOn } from '../identity/test-library.ts'
import type { Consumer, ConsumerContext } from './public.ts'
import { operationLeaf, principalFor } from './public.ts'
import { grantsOf, NO_LAKE } from './test-grants.ts'

const DORA = { name: 'Dora Reis', email: 'dora@example.test' }

type Scenario = Readonly<{
  /** The context Bruno converses in, for the consumer, as the conversation tells the door. */
  context: (w: RolesWorld) => Promise<ConsumerContext>
  revokedBy: readonly ('ROLE' | 'DECLARATION')[]
  /** What the Registro calls the consumer (record.ts AGENT_OF). */
  agent: 'ASSISTANT' | 'BUILDER' | 'CONSTRUTOR' | 'AGENT'
}>

async function released(w: RolesWorld) {
  const { companyId, anaId, projectId, connectionId } = w.on
  await w.on.hub.connectors.grants.grant({
    companyId,
    person: { id: anaId },
    projectId,
    connectionId,
  })
  return projectId
}

function pedidos(w: RolesWorld) {
  return [{ connectionId: w.on.connectionId, operation: OperationId.parse('pedidos') }]
}

const SCENARIOS = {
  assistant: {
    context: async (w) => ({
      ...{ consumer: 'assistant', companyId: w.on.companyId, personId: w.brunoId },
      place: { kind: 'COMPANY' },
      choice: { kind: 'CHOSEN', connections: [w.on.connectionId] },
    }),
    revokedBy: ['ROLE'],
    agent: 'ASSISTANT',
  },
  builder: {
    context: async (w) => ({
      ...{ consumer: 'builder', companyId: w.on.companyId, personId: w.brunoId },
      projectId: await released(w),
    }),
    revokedBy: ['ROLE'],
    agent: 'BUILDER',
  },
  construtor: {
    context: async (w) => ({
      ...{ consumer: 'construtor', companyId: w.on.companyId, personId: w.brunoId },
      projectId: await released(w),
    }),
    revokedBy: ['ROLE'],
    agent: 'CONSTRUTOR',
  },
  agent: {
    context: async (w) => ({
      ...{ consumer: 'agent', companyId: w.on.companyId, personId: w.brunoId },
      place: { kind: 'PROJECT', projectId: await released(w) },
      declared: pedidos(w),
      choice: { kind: 'CHOSEN', connections: [w.on.connectionId] },
    }),
    revokedBy: ['ROLE', 'DECLARATION'],
    agent: 'AGENT',
  },
} satisfies Record<Consumer, Scenario>

async function describedIn(w: RolesWorld, context: ConsumerContext) {
  return Catalog.parse(await w.on.hub.data(principalFor(context), { thread: null }).describe())
}

function viewFor(w: RolesWorld, context: ConsumerContext) {
  return w.on.hub.access.viewOf(principalFor(context))
}

function operationsOf(systems: readonly CatalogSystem[]) {
  return systems.flatMap(({ connection, reads, actions }) =>
    [...reads.map((read) => ({ ...read, effect: 'READ' as const })), ...actions].map(
      ({ operation, effect }) => ({
        leaf: operationLeaf(connection, operation),
        operation,
        effect,
      }),
    ),
  )
}

/** Takes `pedidos` out of Bruno's reach as the scenario does, and the context to ask next. */
async function revoke(
  w: RolesWorld,
  path: Scenario['revokedBy'][number],
  context: ConsumerContext,
): Promise<ConsumerContext> {
  switch (path) {
    case 'ROLE': {
      const { hub, ana, companyId } = w.on
      const changed = await changeRoleOf(hub, ana, companyId, w.brunoId, 'developer')
      assert.equal(changed.statusCode, 200, changed.body)
      return context
    }
    case 'DECLARATION': {
      assert.equal(context.consumer, 'agent')
      return { ...context, declared: [] }
    }
    default:
      return path satisfies never
  }
}

const OUTSIDE = [
  "select query_to_xml('select * from sync.sankhya_clientes', true, false, '')",
  'select relname from pg_class',
]

function recordsOf(w: RolesWorld) {
  return w.on.hub.test.asOwner(
    'select * from data.data_read where company_id = $1 order by at, id',
    [w.on.companyId],
  )
}

/**
 * What Bruno's Prévia reads of `pedidos`: a version on the Prévia that declares it, the connection
 * released to the Projeto, and Bruno's session on the Prévia's host, as the dispatcher holds it.
 */
async function previewOf(w: RolesWorld) {
  const { hub, companyId, projectId, anaId } = w.on
  await released(w)
  const declared = [{ connector: 'sankhya', operations: ['pedidos'] }]
  await hub.test.asOwner(
    'insert into apps.app (project_id, company_id) values ($1, $2) on conflict do nothing',
    [projectId, companyId],
  )
  const versionId = randomUUID().replaceAll('-', '')
  await hub.test.asOwner(
    `insert into apps.app_version (id, company_id, project_id, number, state, manifest, digest,
       sent_by, attempt_key, created_at)
     values ($1, $2, $3, 1, 'ready', $4::jsonb, repeat('0', 64), $5, $1, now())`,
    [
      versionId,
      companyId,
      projectId,
      JSON.stringify(folder({ connectors: declared }).manifest),
      anaId,
    ],
  )
  await hub.test.asOwner('update apps.app set live_version_id = $1 where project_id = $2', [
    versionId,
    projectId,
  ])
  await hub.test.asOwner(
    "update projects.company_database set host = 'db.test.invalid' where company_id = $1",
    [companyId],
  )
  const session = await sessionOf(hub, w.bruno, PEDIDOS_PREVIA)
  return async () => {
    const read = await hub.edge.inject({
      method: 'POST',
      url: '/api/app-connector-calls',
      headers: { 'content-type': 'application/json', [APP_SESSION_HEADER]: session },
      payload: JSON.stringify({
        ...{ host: PEDIDOS_PREVIA, connector: 'sankhya', operation: 'pedidos' },
        ...{ connection: null, input: { codigoEmpresa: 1, page: 0 }, deadlineMs: 5000 },
      }),
    })
    const { kind } = Object(read.json())
    assert.ok(kind === 'OK' || kind === 'NOT_GRANTED', read.body)
    return kind === 'OK' ? ['pedidos'] : []
  }
}

function names(systems: readonly CatalogSystem[]) {
  return operationsOf(systems).map(({ operation }) => operation)
}

for (const [consumer, scenario] of Object.entries(SCENARIOS)) {
  test(`lei (a): nada de fora do alcance aparece pelo nome, em ${consumer}`, async (t) => {
    const w = await rolesWorld(t)
    const context = await scenario.context(w)
    const described = await describedIn(w, context)
    const view = await viewFor(w, context)
    assert.deepEqual(described, {
      kind: 'CATALOG',
      systems: view.list('system'),
    })
  })

  test(`lei (b): o que a porta lista, a porta permite e a execução aceita, em ${consumer}`, async (t) => {
    const w = await rolesWorld(t)
    const context = await scenario.context(w)
    const view = await viewFor(w, context)
    const systems = view.list('system')
    assert.ok(systems.length > 0, 'the scenario lists something')
    for (const { leaf, effect } of operationsOf(systems)) {
      assert.equal(view.may(leaf, effect).kind, 'ALLOWED', leaf)
    }
    const tools = await w.on.hub.connectors.assistant.connections(principalFor(context))
    const offered = new Set(
      tools.flatMap(({ connectionId, reads }) =>
        reads.map(({ operation }) => `${connectionId}:${operation}`),
      ),
    )
    for (const { connection, reads } of systems) {
      for (const { operation } of reads)
        assert.ok(offered.has(`${connection}:${operation}`), operation)
    }
    const outside = { kind: 'REFUSED', reason: 'OUT_OF_REACH' }
    const elsewhere = ConnectionId.parse(randomUUID())
    assert.deepEqual(view.may(operationLeaf(elsewhere, 'clientes'), 'READ'), outside)
  })

  for (const path of scenario.revokedBy) {
    test(`lei (e) em ${consumer} (${path}): tirar pedidos muda a vista seguinte`, async (t) => {
      const w = await rolesWorld(t)
      const context = await scenario.context(w)
      const before = await viewFor(w, context)
      assert.ok(names(before.list('system')).includes('pedidos'))
      const after = await revoke(w, path, context)
      const next = await viewFor(w, after)
      assert.ok(!names(next.list('system')).includes('pedidos'))
      assert.deepEqual(next.may(operationLeaf(w.on.connectionId, 'pedidos'), 'READ'), {
        kind: 'REFUSED',
        reason: 'OUT_OF_REACH',
      })
    })
  }

  test(`lei (f): a consulta que lê por fora recusa e deixa linha, em ${consumer}`, async (t) => {
    const w = await rolesWorld(t)
    const data = w.on.hub.data(principalFor(await scenario.context(w)), { thread: null })
    for (const sql of OUTSIDE)
      assert.deepEqual(await data.read({ kind: 'QUERY', sql }), { kind: 'NOT_IN_CATALOG' }, sql)
    const rows = await recordsOf(w)
    assert.deepEqual(
      rows.map(({ verb, query, outcome, agent }) => ({ verb, query, outcome, agent })),
      OUTSIDE.map((query) => ({
        ...{ verb: 'QUERY', query, outcome: 'NOT_IN_CATALOG' },
        agent: scenario.agent,
      })),
    )
    assert.ok(rows.every((row) => row.rows === null))
  })
}

test('a escolha estreita os sistemas: CHOSEN lista as escolhidas que a pessoa alcança, ANY todas as alcançadas', async (t) => {
  const w = await rolesWorld(t)
  const elsewhere = ConnectionId.parse(randomUUID())
  function assistant(choice: Extract<ConsumerContext, { consumer: 'assistant' }>['choice']) {
    return viewFor(w, {
      ...{ consumer: 'assistant', companyId: w.on.companyId, personId: w.brunoId },
      ...{ place: { kind: 'COMPANY' }, choice },
    })
  }
  const any = await assistant({ kind: 'ANY' })
  const chosen = await assistant({ kind: 'CHOSEN', connections: [w.on.connectionId, elsewhere] })
  const none = await assistant({ kind: 'CHOSEN', connections: [elsewhere] })
  assert.deepEqual(
    any.list('system').map(({ connection }) => connection),
    [w.on.connectionId],
  )
  assert.deepEqual(chosen.list('system'), any.list('system'))
  assert.deepEqual(none.list('system'), [])
})

test('um acesso, todos os consumidores: o mesmo desenvolvedor vê o mesmo no Assistente, no Builder e no Construtor, e sem ele nada', async (t) => {
  const w = await rolesWorld(t)
  const { hub, ana, companyId, connectionId } = w.on
  assert.equal((await changeRoleOf(hub, ana, companyId, w.brunoId, 'developer')).statusCode, 200)
  const project = `/api/companies/${companyId}/projects/${w.on.projectId}`
  assert.equal((await call(hub, ana, 'PUT', `${project}/people/${w.brunoId}`)).statusCode, 204)
  const consumers = ['assistant', 'builder', 'construtor'] as const
  const previa = await previewOf(w)
  async function seen() {
    const catalogs = await Promise.all(
      consumers.map(async (consumer) =>
        names((await viewFor(w, await SCENARIOS[consumer].context(w))).list('system')),
      ),
    )
    return [...catalogs, await previa()]
  }
  assert.deepEqual(await seen(), [[], [], [], []], 'without a grant, nothing')
  const grants = grantsOf(hub, companyId)
  const bruno = { kind: 'PERSON', personId: w.brunoId }
  await grants.set(ana, bruno, connectionId, { kind: 'TOOLS', operations: ['pedidos'] })
  assert.deepEqual(await seen(), [['pedidos'], ['pedidos'], ['pedidos'], ['pedidos']])
  await grants.set(ana, bruno, connectionId, { kind: 'NONE' })
  assert.deepEqual(await seen(), [[], [], [], []], 'taken, nothing again')
})

test('uma tabela, todas as portas: a mesma desenvolvedora vê a tabela em Dados, envia a versão que a lê e abre a Prévia, e sem ela nada', async (t) => {
  const w = await companyForVersions(t)
  const { tableId } = await plantLakeTable(w, 'sankhya_tgfcab', ['nunota'])
  const notas = { alias: 'notas', table: 'sankhya_tgfcab', columns: ['nunota'] }
  assert.ok((await send(w, w.ana, folder({ data: [notas] }))).number !== undefined)
  const dora = await memberOn(w.hub, w.companyId, DORA, 'developer')
  await w.give(dora)
  const grants = grantsOf(w.hub, w.companyId)
  async function seen() {
    const listed = await call(w.hub, dora, 'GET', `/api/companies/${w.companyId}/lake-tables`)
    const tables = Array.from(Object(listed.json()), (table) => Object(table).id)
    const sent = await send(w, dora, folder({ data: [notas] }))
    const preview = await frameHandoff(w.hub, dora, {
      host: PEDIDOS_PREVIA,
      binding: browser().hash,
    })
    if (preview.statusCode !== 200) {
      assert.equal(Object(preview.json()).code, 'APP_DATA_NOT_REACHED', preview.body)
    }
    return [tables.includes(tableId), sent.preview?.state === 'ready', preview.statusCode === 200]
  }
  assert.deepEqual(await seen(), [false, false, false], 'without a grant, no door')
  const doraOnly = { kind: 'PERSON', personId: dora.id }
  await grants.lake(w.ana, doraOnly, { ...NO_LAKE, current: { kind: 'TABLES', tables: [tableId] } })
  assert.deepEqual(await seen(), [true, true, true])
  await grants.lake(w.ana, doraOnly, NO_LAKE)
  assert.deepEqual(await seen(), [false, false, false], 'taken, no door again')
})
