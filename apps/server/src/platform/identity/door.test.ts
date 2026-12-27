// Defect: a migrated operation answers a person without its permission otherwise than before, or
// does part of its work for them.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { companyWithMember } from '../../modules/projects/test-company-with-member.ts'
import { call, personOn, post, problem, refusal } from '../../testing/test-hub.ts'
import { forgetfulHub } from './test-gate.ts'

const NOT_FOUND = refusal('NOT_FOUND', 404, 'Não encontramos o que você procurou.')
const QUERY = { name: 'Vendas', sql: 'select 1', shared: true }

/** A company with one shared query of its owner, and a signed-in person who is not in it. */
async function outsiderOf(t: TestContext) {
  const { hub, ana, companyId } = await companyWithMember(t)
  const url = `/api/companies/${companyId}/data/saved-queries`
  const made = await post(hub, ana, url, QUERY)
  assert.equal(made.statusCode, 201, made.body)
  const outsider = await personOn(hub, { name: 'Ze Fora', email: 'ze@example.test' })
  function stored() {
    return hub.test.asOwner('select name from saved_queries.saved_query')
  }
  return { hub, outsider, url, queryId: String(Object(made.json()).id), stored }
}

test('listSavedQueries: quem não é da empresa recebe o mesmo não encontrado', async (t) => {
  const { hub, outsider, url } = await outsiderOf(t)
  const reply = await call(hub, outsider, 'GET', url)
  assert.equal(reply.statusCode, 404, reply.body)
  assert.deepEqual(problem(reply), NOT_FOUND)
})

test('saveQuery: quem não é da empresa recebe o mesmo não encontrado, e nada é salvo', async (t) => {
  const { hub, outsider, url, stored } = await outsiderOf(t)
  const reply = await post(hub, outsider, url, { ...QUERY, name: 'Invasor' })
  assert.equal(reply.statusCode, 404, reply.body)
  assert.deepEqual(problem(reply), NOT_FOUND)
  assert.deepEqual(await stored(), [{ name: 'Vendas' }])
})

test('deleteSavedQuery: quem não é da empresa recebe o mesmo não encontrado, e a consulta fica', async (t) => {
  const { hub, outsider, url, queryId, stored } = await outsiderOf(t)
  const reply = await call(hub, outsider, 'DELETE', `${url}/${queryId}`)
  assert.equal(reply.statusCode, 404, reply.body)
  assert.deepEqual(problem(reply), NOT_FOUND)
  assert.deepEqual(await stored(), [{ name: 'Vendas' }])
})

test('createProject: o membro, cujo papel não cria, recebe o mesmo não encontrado, e nada é criado', async (t) => {
  const { hub, bruno, projects } = await companyWithMember(t)
  const reply = await post(hub, bruno, projects, { name: 'Pedidos' }, randomUUID())
  assert.equal(reply.statusCode, 404, reply.body)
  assert.deepEqual(problem(reply), NOT_FOUND)
  assert.deepEqual(hub.neon.calls, [])
  assert.deepEqual(await hub.test.asOwner('select name from projects.project'), [])
  assert.deepEqual(await hub.test.asOwner('select state from projects.company_database'), [])
})

test('a porta: resposta dada sem admissão é 500, sem o corpo que o handler devolveu', async () => {
  const { app, reached } = await forgetfulHub()
  const url = `/api/companies/${'a'.repeat(32)}/data/saved-queries`
  const reply = await app.inject({ method: 'GET', url })
  assert.deepEqual(reached, ['person-1'])
  assert.equal(reply.statusCode, 500, reply.body)
  assert.deepEqual(
    problem(reply),
    refusal('INTERNAL_UNEXPECTED', 500, 'Algo deu errado dentro do Conexus.'),
  )
})
