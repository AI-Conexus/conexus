import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { SavedQuery } from '@conexus/hub-api'
import { call, personOn, post } from '../identity/test-hub.ts'
import { companyOn, memberOn } from '../identity/test-library.ts'

const SQL = 'select vlrnota from bronze.sankhya__notas'

async function world(t: Parameters<typeof companyOn>[0]) {
  const { hub, ana, companyId } = await companyOn(t)
  const bia = await memberOn(hub, companyId, { name: 'Bia', email: 'bia@example.test' }, 'member')
  const url = `/api/companies/${companyId}/data/saved-queries`
  async function saved(person: typeof ana, name: string) {
    const reply = await post(hub, person, url, { name, sql: SQL })
    assert.equal(reply.statusCode, 201, reply.body)
    return SavedQuery.parse(reply.json())
  }
  async function listed(person: typeof ana) {
    const reply = await call(hub, person, 'GET', url)
    assert.equal(reply.statusCode, 200, reply.body)
    return SavedQuery.array().parse(Object(reply.json()).queries)
  }
  return { hub, ana, bia, url, saved, listed }
}

test('cada membro salva, lista da mais nova para a mais antiga e apaga as próprias consultas', async (t) => {
  const on = await world(t)
  const first = await on.saved(on.ana, '  Vendas por vendedor  ')
  assert.deepEqual([first.name, first.sql], ['Vendas por vendedor', SQL])
  const second = await on.saved(on.ana, 'Vendas por vendedor')
  const ofBia = await on.saved(on.bia, 'Da Bia')
  assert.deepEqual(await on.listed(on.ana), [second, first])
  assert.deepEqual(await on.listed(on.bia), [ofBia])

  const gone = await call(on.hub, on.ana, 'DELETE', `${on.url}/${first.id}`)
  assert.equal(gone.statusCode, 204, gone.body)
  assert.deepEqual(await on.listed(on.ana), [second])
})

test('a consulta de outra pessoa e a que não existe respondem NOT_FOUND, e a linha fica', async (t) => {
  const on = await world(t)
  const ofAna = await on.saved(on.ana, 'Da Ana')
  for (const id of [ofAna.id, randomUUID()]) {
    const reply = await call(on.hub, on.bia, 'DELETE', `${on.url}/${id}`)
    assert.equal(reply.statusCode, 404, reply.body)
    assert.equal(Object(reply.json()).code, 'NOT_FOUND')
  }
  assert.deepEqual(await on.listed(on.ana), [ofAna])
})

test('nome vazio ou de 81 caracteres e SQL vazio são recusados, e nada é salvo', async (t) => {
  const on = await world(t)
  for (const body of [
    { name: '   ', sql: SQL },
    { name: 'x'.repeat(81), sql: SQL },
    { name: 'Vendas', sql: '  ' },
    { name: 'Vendas', sql: 'x'.repeat(4001) },
  ]) {
    const reply = await post(on.hub, on.ana, on.url, body)
    assert.equal(reply.statusCode, 400, reply.body)
  }
  await on.saved(on.ana, 'x'.repeat(80))
  assert.equal((await on.listed(on.ana)).length, 1)
})

test('quem não é da empresa recebe NOT_FOUND nas três rotas', async (t) => {
  const on = await world(t)
  const ofAna = await on.saved(on.ana, 'Da Ana')
  const stranger = await personOn(on.hub, { name: 'Ze Fora', email: 'ze@example.test' })
  for (const reply of [
    await call(on.hub, stranger, 'GET', on.url),
    await post(on.hub, stranger, on.url, { name: 'Minha', sql: SQL }),
    await call(on.hub, stranger, 'DELETE', `${on.url}/${ofAna.id}`),
  ]) {
    assert.equal(reply.statusCode, 404, reply.body)
  }
  assert.deepEqual(await on.listed(on.ana), [ofAna])
})
