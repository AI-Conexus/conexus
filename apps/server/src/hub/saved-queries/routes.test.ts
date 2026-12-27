import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { SavedQuery } from '@conexus/contracts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { companyOn, memberOn, plantCompany } from '../../platform/identity/test-library.ts'
import { call, personOn, post } from '../../testing/test-hub.ts'

const SQL = 'select vlrnota from bronze.sankhya__notas'

async function world(t: Parameters<typeof companyOn>[0]) {
  const { hub, ana, companyId } = await companyOn(t)
  const bia = await memberOn(hub, companyId, { name: 'Bia', email: 'bia@example.test' }, 'member')
  const url = `/api/companies/${companyId}/data/saved-queries`
  async function saved(person: typeof ana, name: string, shared = false) {
    const reply = await post(hub, person, url, { name, sql: SQL, shared })
    assert.equal(reply.statusCode, 201, reply.body)
    return SavedQuery.parse(reply.json())
  }
  async function listed(person: typeof ana) {
    const reply = await call(hub, person, 'GET', url)
    assert.equal(reply.statusCode, 200, reply.body)
    return SavedQuery.array().parse(Object(reply.json()).queries)
  }
  /** The company lets the person read the whole bronze layer, which is one lake table or more. */
  async function reads(person: typeof ana) {
    const set = await grantsOf(hub, companyId).lake(
      ana,
      { kind: 'PERSON', personId: person.id },
      { ...NO_LAKE, bronze: { kind: 'LAYER' } },
    )
    assert.equal(set.statusCode, 204, set.body)
  }
  return { hub, ana, bia, url, saved, listed, reads }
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
  const again = await call(on.hub, on.ana, 'DELETE', `${on.url}/${first.id}`)
  assert.equal(again.statusCode, 404, again.body)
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
    { name: '   ', sql: SQL, shared: false },
    { name: 'x'.repeat(81), sql: SQL, shared: false },
    { name: 'Vendas', sql: '  ', shared: false },
    { name: 'Vendas', sql: 'x'.repeat(4001), shared: false },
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
    await post(on.hub, stranger, on.url, { name: 'Minha', sql: SQL, shared: false }),
    await call(on.hub, stranger, 'DELETE', `${on.url}/${ofAna.id}`),
  ]) {
    assert.equal(reply.statusCode, 404, reply.body)
  }
  assert.deepEqual(await on.listed(on.ana), [ofAna])
})

test('uma consulta da empresa aparece para os outros com o nome de quem salvou; a minha não', async (t) => {
  const on = await world(t)
  await on.reads(on.bia)
  const shared = await on.saved(on.ana, 'Da empresa', true)
  const mine = await on.saved(on.ana, 'Só minha')
  assert.deepEqual(shared.owner.name, 'Ana Lima')
  assert.deepEqual([shared.shared, shared.mine], [true, true])
  assert.deepEqual([mine.shared, mine.mine], [false, true])
  const seen = await on.listed(on.bia)
  assert.deepEqual(
    seen.map((query) => [query.name, query.owner.name, query.mine, query.shared]),
    [['Da empresa', 'Ana Lima', false, true]],
  )
  assert.deepEqual(await on.listed(on.ana), [mine, shared])
})

test('apagar a consulta da empresa de outra pessoa responde NOT_FOUND, e a linha fica', async (t) => {
  const on = await world(t)
  await on.reads(on.bia)
  const shared = await on.saved(on.ana, 'Da empresa', true)
  const reply = await call(on.hub, on.bia, 'DELETE', `${on.url}/${shared.id}`)
  assert.equal(reply.statusCode, 404, reply.body)
  assert.equal(Object(reply.json()).code, 'NOT_FOUND')
  assert.equal((await on.listed(on.bia)).length, 1)
  const own = await call(on.hub, on.ana, 'DELETE', `${on.url}/${shared.id}`)
  assert.equal(own.statusCode, 204, own.body)
  assert.deepEqual(await on.listed(on.bia), [])
})

test('uma consulta da empresa não aparece em outra empresa', async (t) => {
  const on = await world(t)
  await on.reads(on.bia)
  await on.saved(on.ana, 'Da empresa', true)
  const elsewhere = await plantCompany(on.hub.test, on.ana.id, 'Outra Empresa')
  const reply = await call(on.hub, on.ana, 'GET', `/api/companies/${elsewhere}/data/saved-queries`)
  assert.equal(reply.statusCode, 200, reply.body)
  assert.deepEqual(Object(reply.json()).queries, [])
  assert.equal((await on.listed(on.bia)).length, 1)
})

test('quem não lê nenhuma tabela do lake lista só as suas; com uma tabela legível, lista as da empresa', async (t) => {
  const on = await world(t)
  const shared = await on.saved(on.ana, 'Da empresa', true)
  const ofBia = await on.saved(on.bia, 'Da Bia')
  assert.deepEqual(await on.listed(on.bia), [ofBia])
  await on.reads(on.bia)
  assert.deepEqual(
    (await on.listed(on.bia)).map(({ id }) => id),
    [ofBia.id, shared.id],
  )
})
