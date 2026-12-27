import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { Person } from '@conexus/contracts'
import { CompanyId, Email, PersonId, ProjectId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { memberOn, plantCompany } from '../../../platform/identity/test-library.ts'
import type { Hub } from '../../../testing/test-hub.ts'
import { ANA_OWNER, BRUNO, hubOn, id, personOn } from '../../../testing/test-hub.ts'
import type { ConversationThreads } from './index.ts'
import { createConversations, ownerOf, resourceIdOf } from './index.ts'

type Forgotten = Parameters<ConversationThreads['forget']>[0]

function personOf(who: { id: string }, name: string): Person {
  return { id: PersonId.parse(who.id), name, email: Email.parse(`${name}@example.test`) }
}

async function plantProject(hub: Hub, companyId: string, name: string) {
  const projectId = id()
  await hub.test.asOwner(
    `insert into projects.project (id, company_id, name, attempt_key, created_at)
     values ($1, $2, $3, $1, now())`,
    [projectId, companyId, name],
  )
  return ProjectId.parse(projectId)
}

/**
 * Empresa A: Ana (owner) and Bruno (developer), the Projetos Pedidos and Vendas, both given to Bruno,
 * and a `threads` that records.
 */
async function world(t: TestContext, fail?: (call: Forgotten) => boolean) {
  const hub = await hubOn(t)
  const anaAccount = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, anaAccount.id))
  const brunoAccount = await memberOn(hub, companyId, BRUNO, 'developer')
  const calls: Forgotten[] = []
  const threads: ConversationThreads = {
    async forget(call) {
      if (fail?.(call)) throw new Error('MASTRA_DOWN')
      calls.push(call)
    },
  }
  const conversations = createConversations({
    database: hub.test.database,
    identity: hub.identity,
    threads,
  })
  const pedidos = await plantProject(hub, companyId, 'Pedidos')
  const vendas = await plantProject(hub, companyId, 'Vendas')
  for (const projectId of [pedidos, vendas]) {
    await hub.test.asOwner(
      'insert into projects.project_member (company_id, project_id, person_id) values ($1, $2, $3)',
      [companyId, projectId, brunoAccount.id],
    )
  }
  return {
    hub,
    conversations,
    calls,
    companyId,
    ana: personOf(anaAccount, 'ana'),
    bruno: personOf(brunoAccount, 'bruno'),
    pedidos,
    vendas,
  }
}

function rows(hub: Hub) {
  return hub.test.asOwner('select id, project_id, person_id from projects.conversation')
}

test('open é idempotente pela chave, recusa a chave reusada com um Projeto diferente e o Projeto que sai', async (t) => {
  const { hub, conversations, ana, companyId, pedidos, vendas } = await world(t)
  const input = {
    companyId,
    projectId: pedidos,
    agent: 'builder',
    attemptKey: 'tentativa-1',
  } as const
  const first = await conversations.open(ana, input)
  const again = await conversations.open(ana, input)
  assert.equal(first.created, true)
  assert.equal(again.created, false)
  assert.equal(again.conversation.id, first.conversation.id)
  assert.equal((await rows(hub)).length, 1)

  await assert.rejects(conversations.open(ana, { ...input, projectId: vendas }), {
    code: 'IDEMPOTENCY_CONFLICT',
  })

  await hub.test.asOwner(`update projects.project set deleting_since = now() where id = $1`, [
    vendas,
  ])
  await assert.rejects(conversations.open(ana, { ...input, projectId: vendas, attemptKey: 'k2' }), {
    code: 'NOT_FOUND',
  })
  await assert.rejects(
    conversations.open(ana, { ...input, projectId: undefined, attemptKey: 'k3' }),
    {
      code: 'NOT_FOUND',
    },
  )
  assert.equal((await rows(hub)).length, 1)
})

test('open recusa quem não é da empresa', async (t) => {
  const { hub, conversations, companyId, pedidos } = await world(t)
  const outsider = personOf(await personOn(hub, { name: 'Zé', email: 'ze@example.test' }), 'ze')
  await assert.rejects(
    conversations.open(outsider, {
      companyId,
      projectId: pedidos,
      agent: 'builder',
      attemptKey: 'k',
    }),
  )
  assert.equal((await rows(hub)).length, 0)
})

test('a linha sai em cascata com o Projeto, com a pessoa e com a empresa', async (t) => {
  const { hub, conversations, ana, bruno, companyId, pedidos, vendas } = await world(t)
  function open(person: Person, projectId: ProjectId, attemptKey: string) {
    return conversations.open(person, { companyId, projectId, agent: 'builder', attemptKey })
  }
  await open(ana, pedidos, 'a')
  await open(ana, vendas, 'b')
  await open(bruno, vendas, 'c')
  assert.equal((await rows(hub)).length, 3)

  await hub.test.asOwner(`delete from projects.project where id = $1`, [pedidos])
  assert.equal((await rows(hub)).length, 2)
  await hub.test.asOwner(`delete from auth.member where user_id = $1`, [bruno.id])
  assert.deepEqual(
    (await rows(hub)).map((row) => row.person_id),
    [ana.id],
  )
  await hub.test.asOwner(`delete from auth.member where company_id = $1`, [companyId])
  await hub.test.asOwner(`delete from auth.company where id = $1`, [companyId])
  assert.equal((await rows(hub)).length, 0)
})

test('release solta as linhas do Projeto, thread antes da linha, e repete até terminar', async (t) => {
  let failing = false
  let second = ''
  const { hub, conversations, calls, ana, bruno, companyId, pedidos, vendas } = await world(
    t,
    (call) => failing && call.id === second,
  )
  function open(person: Person, projectId: ProjectId, attemptKey: string) {
    return conversations.open(person, { companyId, projectId, agent: 'builder', attemptKey })
  }
  const one = (await open(ana, pedidos, 'a')).conversation
  second = (await open(bruno, pedidos, 'b')).conversation.id
  const other = (await open(ana, vendas, 'c')).conversation

  failing = true
  await assert.rejects(conversations.release({ companyId, projectId: pedidos }), /MASTRA_DOWN/)
  assert.deepEqual(
    (await rows(hub)).map((row) => row.id).sort(),
    [second, other.id].sort(),
    'a primeira saiu, a segunda ficou, a de outro Projeto não foi tocada',
  )

  failing = false
  await conversations.release({ companyId, projectId: pedidos })
  assert.deepEqual(
    (await rows(hub)).map((row) => row.id),
    [other.id],
  )
  assert.deepEqual(calls.map((call) => call.id).sort(), [one.id, second].sort())
  const forgotten = calls.find((call) => call.id === one.id)
  assert.equal(forgotten?.agent, 'builder')
  assert.equal(forgotten?.resourceId, resourceIdOf(one))
  assert.ok(!calls.some((call) => call.id === other.id))

  await conversations.release({ companyId, personId: ana.id })
  assert.equal((await rows(hub)).length, 0)
  await conversations.release({ companyId })
})

test('a pessoa só alcança as conversas dela, por find, por list e pela política', async (t) => {
  const { hub, conversations, ana, bruno, companyId, pedidos } = await world(t)
  const made = (
    await conversations.open(ana, {
      companyId,
      projectId: pedidos,
      agent: 'builder',
      attemptKey: 'a',
    })
  ).conversation
  const asBruno = await conversations.find(bruno, { companyId, conversationId: made.id })
  assert.equal(asBruno, undefined)
  assert.deepEqual(await conversations.find(ana, { companyId, conversationId: made.id }), made)
  const listed = { companyId, projectId: pedidos, agent: 'builder' } as const
  assert.deepEqual(await conversations.list(bruno, listed), [])
  assert.deepEqual(await conversations.list(ana, listed), [made])

  const raw = await hub.test.database.read(
    { kind: 'COMPANY', companyId, personId: bruno.id },
    (tx) => tx.execute(sql`select id from projects.conversation`),
  )
  assert.equal(raw.rows.length, 0)
})

test('list traz as mais novas primeiro, só do Projeto e do agente pedidos', async (t) => {
  const { conversations, ana, companyId, pedidos, vendas } = await world(t)
  function open(projectId: ProjectId, attemptKey: string) {
    return conversations.open(ana, { companyId, projectId, agent: 'builder', attemptKey })
  }
  const old = (await open(pedidos, 'a')).conversation
  const recent = (await open(pedidos, 'b')).conversation
  await open(vendas, 'c')
  const listed = await conversations.list(ana, { companyId, projectId: pedidos, agent: 'builder' })
  assert.deepEqual(
    listed.map((row) => row.id),
    [recent.id, old.id],
  )
})

test('resourceIdOf tem duas formas, com e sem Projeto, e ownerOf lê as duas de volta', () => {
  const companyId = CompanyId.parse('c'.repeat(32))
  const personId = PersonId.parse('p1')
  const projectId = ProjectId.parse('j'.repeat(32))
  assert.equal(
    resourceIdOf({ companyId, projectId: null, personId }),
    `company:${companyId}:person:p1`,
  )
  assert.equal(
    resourceIdOf({ companyId, projectId, personId }),
    `company:${companyId}:project:${projectId}:person:p1`,
  )
  for (const owner of [
    { companyId, projectId: null, personId },
    { companyId, projectId, personId },
  ])
    assert.deepEqual(ownerOf(resourceIdOf(owner)), owner)
  for (const wrong of [
    'company:x',
    `company:${companyId}`,
    `company:${companyId}:person:`,
    `company:c:person:p1`,
  ])
    assert.throws(() => ownerOf(wrong), { code: 'INTERNAL_UNEXPECTED' }, wrong)
})
