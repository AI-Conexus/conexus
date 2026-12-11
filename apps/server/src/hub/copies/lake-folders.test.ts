import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { NO_LAKE } from '../access/test-grants.ts'
import type { Person } from '../identity/test-hub.ts'
import { call, personOn, post } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import { DAILY, lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'

async function foldersOn(t: TestContext) {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const marked = await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })
  assert.equal(marked.statusCode, 200, marked.body)
  const company = `/api/companies/${on.companyId}`
  function at(layer: string) {
    return `${company}/lake-layers/${layer}/folders`
  }

  function make(layer: string, path: string, who: Person = on.ana) {
    return post(on.hub, who, at(layer), { path })
  }
  async function made(layer: string, path: string) {
    const answered = await make(layer, path)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function listed(layer: string, who: Person = on.ana) {
    const answered = await call(on.hub, who, 'GET', at(layer))
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }
  async function mark(who: Person, lake: object) {
    const to = { kind: 'PERSON', personId: who.id }
    const body = { to, lake: { ...NO_LAKE, ...lake } }
    const answered = await call(on.hub, on.ana, 'PUT', `${company}/data-grants/lake`, body)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function goldModel(name: string) {
    await on.rows(
      `insert into treatment.model (id, company_id, name, description, created_by, created_at)
       values ($1, $2, $3, '', $4, now())`,
      [crypto.randomUUID(), on.companyId, name, on.ana.id],
    )
  }
  async function tableId(name: string) {
    const [row] = await on.rows(`select id from copies.lake_table where name = $1`, [name])
    return String(row?.id)
  }
  return { ...on, at, make, made, listed, mark, goldModel, tableId }
}

// Marking "Notas e pedidos" copies the list of what Sankhya deleted from it too, which has no
// treated table.
const BRONZE = {
  path: 'sankhya',
  tables: ['sankhya__notas', 'sankhya__notas_excluidas', 'sankhya__parceiros'],
}
const SILVER = { path: 'sankhya', tables: ['sankhya__notas', 'sankhya__parceiros'] }

test('criar a pasta: um e dois níveis entram, cada recusa com o seu código, e a vazia aparece', async (t) => {
  const on = await foldersOn(t)
  assert.deepEqual(await on.listed('bronze'), [BRONZE], 'a ligação já é uma pasta')
  assert.deepEqual(await on.listed('gold'), [])

  await on.made('silver', 'vendas__norte')
  await on.made('gold', 'vendas')
  for (const path of ['Vendas', 'vendas__', '__vendas', 'vendas___norte', 'a'.repeat(58)]) {
    const refused = await on.make('silver', path)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [422, 'LAKE_FOLDER_NAME_INVALID'], path)
  }
  const deep = await on.make('silver', 'vendas__norte__sul')
  assert.deepEqual([deep.statusCode, codeOf(deep)], [422, 'LAKE_FOLDER_TOO_DEEP'])
  for (const [layer, path] of [
    ['silver', 'vendas__norte'],
    ['silver', 'vendas'],
    ['bronze', 'sankhya'],
    ['gold', 'vendas'],
  ] as const) {
    const taken = await on.make(layer, path)
    assert.deepEqual(
      [taken.statusCode, codeOf(taken)],
      [409, 'LAKE_FOLDER_NAME_TAKEN'],
      `${layer} ${path}`,
    )
  }
  assert.deepEqual(await on.listed('silver'), [
    SILVER,
    { path: 'vendas', tables: [] },
    { path: 'vendas__norte', tables: [] },
  ])
})

test('duas criações ao mesmo tempo: uma entra, a outra é o nome já usado', async (t) => {
  const on = await foldersOn(t)
  const both = await Promise.all([on.make('silver', 'rh'), on.make('silver', 'rh')])
  assert.deepEqual(both.map((each) => each.statusCode).sort(), [204, 409])
})

test('cada pasta traz as tabelas que estão direto nela, e a tabela de uma subpasta fica na subpasta', async (t) => {
  const on = await foldersOn(t)
  for (const name of ['vendas__metas', 'vendas__norte__metas', 'solta']) await on.goldModel(name)
  assert.deepEqual(await on.listed('gold'), [
    { path: 'vendas', tables: ['vendas__metas'] },
    { path: 'vendas__norte', tables: ['vendas__norte__metas'] },
  ])
})

test('quem não administra vê só as pastas e as tabelas que as marcas alcançam, com o caminho até elas', async (t) => {
  const on = await foldersOn(t)
  const caio = await on.member('Caio', 'member')
  for (const name of ['vendas__metas', 'vendas__norte__metas', 'vendasx__fake', 'rh__salarios'])
    await on.goldModel(name)
  await on.made('gold', 'vendas__vazia')
  await on.made('silver', 'vendas')
  assert.deepEqual(await on.listed('gold', caio), [], 'sem marca, nada')

  await on.mark(caio, { gold: { kind: 'FOLDERS', folders: ['vendas'], models: [] } })
  assert.deepEqual(await on.listed('gold', caio), [
    { path: 'vendas', tables: ['vendas__metas'] },
    { path: 'vendas__norte', tables: ['vendas__norte__metas'] },
    { path: 'vendas__vazia', tables: [] },
  ])
  assert.deepEqual(await on.listed('silver', caio), [], 'a marca é da camada dela')

  await on.mark(caio, { gold: { kind: 'FOLDERS', folders: ['vendas__norte'], models: [] } })
  assert.deepEqual(await on.listed('gold', caio), [
    { path: 'vendas', tables: [] },
    { path: 'vendas__norte', tables: ['vendas__norte__metas'] },
  ])

  await on.mark(caio, { bronze: { kind: 'TABLES', tables: [await on.tableId(NOTAS.name)] } })
  assert.deepEqual(await on.listed('bronze', caio), [
    { path: 'sankhya', tables: ['sankhya__notas'] },
  ])
  assert.deepEqual(await on.listed('gold', caio), [], 'a marca trocada não deixa nada')

  await on.mark(caio, { silver: { kind: 'LAYER' } })
  assert.deepEqual(await on.listed('silver', caio), [SILVER, { path: 'vendas', tables: [] }])
})

test('só quem administra o acesso cria; de fora da empresa não lista; a camada é uma das três', async (t) => {
  const on = await foldersOn(t)
  const bia = await on.member('Bia', 'member')
  const refused = await on.make('silver', 'rh', bia)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  const outside = await call(on.hub, stranger, 'GET', on.at('silver'))
  assert.deepEqual([outside.statusCode, codeOf(outside)], [404, 'NOT_FOUND'])
  const raw = await call(on.hub, on.ana, 'GET', on.at('raw'))
  assert.deepEqual([raw.statusCode, codeOf(raw)], [404, 'NOT_FOUND'])
})
