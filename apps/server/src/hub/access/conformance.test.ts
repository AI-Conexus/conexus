import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { CatalogSystem } from '@conexus/hub-api'
import { Catalog, ConnectionId, OperationId } from '@conexus/hub-api'
import type { RolesWorld } from '../data/test-company.ts'
import { rolesWorld } from '../data/test-company.ts'
import { changeRoleOf } from '../identity/test-library.ts'
import type { Consumer, ConsumerContext } from './public.ts'
import { operationLeaf, principalFor } from './public.ts'
import { grantsOf } from './test-grants.ts'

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
  const consumers = ['assistant', 'builder', 'construtor'] as const
  async function seen() {
    return Promise.all(
      consumers.map(async (consumer) =>
        names((await viewFor(w, await SCENARIOS[consumer].context(w))).list('system')),
      ),
    )
  }
  assert.deepEqual(await seen(), [[], [], []], 'without a grant, nothing')
  const grants = grantsOf(hub, companyId)
  const bruno = { kind: 'PERSON', personId: w.brunoId }
  await grants.set(ana, bruno, connectionId, { kind: 'TOOLS', operations: ['pedidos'] })
  assert.deepEqual(await seen(), [['pedidos'], ['pedidos'], ['pedidos']])
  await grants.set(ana, bruno, connectionId, { kind: 'NONE' })
  assert.deepEqual(await seen(), [[], [], []], 'taken, nothing again')
})
