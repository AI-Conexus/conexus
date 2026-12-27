import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, plantCompany } from '../../../platform/identity/test-library.ts'
import { BRUNO, personOn } from '../../../testing/test-hub.ts'
import { moveOn } from './test-table-move.ts'

test('o nome que uma troca deixou leva ao nome de hoje da Silver, mesmo depois de duas trocas', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.folder('silver', 'compras')

  await on.moved('silver', 'sankhya__notas', 'vendas')
  const once = await on.movedTo('silver', 'sankhya__notas')
  assert.deepEqual([once.statusCode, once.json()], [200, { name: 'vendas__notas' }])

  await on.moved('silver', 'vendas__notas', 'compras')
  for (const old of ['sankhya__notas', 'vendas__notas']) {
    const answered = await on.movedTo('silver', old)
    assert.deepEqual([answered.statusCode, answered.json()], [200, { name: 'compras__notas' }], old)
  }
  assert.equal((await on.record()).moved.length, 2)
})

test('o nome que uma troca deixou leva ao nome de hoje do modelo Gold, mesmo depois de duas trocas', async (t) => {
  const on = await moveOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  await on.folder('gold', 'metas')
  await on.folder('gold', 'extras')

  await on.moved('gold', 'venda', 'metas')
  await on.moved('gold', 'metas__venda', 'extras')

  for (const old of ['venda', 'metas__venda']) {
    const answered = await on.movedTo('gold', old)
    assert.deepEqual([answered.statusCode, answered.json()], [200, { name: 'extras__venda' }], old)
  }
})

test('voltar ao nome antigo: o nome de hoje não leva a lugar nenhum, e o do meio leva ao de hoje', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  await on.moved('silver', 'vendas__notas', 'sankhya')

  assert.equal((await on.movedTo('silver', 'sankhya__notas')).statusCode, 404)
  const middle = await on.movedTo('silver', 'vendas__notas')
  assert.deepEqual([middle.statusCode, middle.json()], [200, { name: 'sankhya__notas' }])
})

test('sem forward: nome que nunca existiu, nome de hoje, Bronze, quem não lê o tratamento e outra empresa recebem 404', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  const caio = await on.member('Caio', 'member')
  const bruno = await personOn(on.hub, BRUNO)
  await plantCompany(on.hub.test, bruno.id, 'Outra Empresa')

  for (const [area, table] of [
    ['silver', 'nunca__existiu'],
    ['silver', 'vendas__notas'],
    ['gold', 'sankhya__notas'],
    ['bronze', 'sankhya__notas'],
  ] as const) {
    const refused = await on.movedTo(area, table)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'], `${area} ${table}`)
  }
  assert.equal((await on.movedTo('silver', 'sankhya__notas', caio)).statusCode, 404)
  assert.equal((await on.movedTo('silver', 'sankhya__notas', bruno)).statusCode, 404)
})

test('uma troca recusada ou que não muda o nome não deixa forward', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  on.aws.seedTables('silver/sankhya__notas', 'silver/vendas__notas')
  assert.equal((await on.move('silver', 'sankhya__notas', 'vendas')).statusCode, 409)
  assert.equal((await on.move('silver', 'sankhya__notas', 'sankhya')).statusCode, 200)
  assert.deepEqual((await on.record()).moved, [])
})

test('a tabela de um nome que deixou forward sai: o nome antigo volta a ser 404', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  await on.rows(`delete from copies.lake_table where name = 'sankhya__notas'`)

  assert.equal((await on.movedTo('silver', 'sankhya__notas')).statusCode, 404)
})

test('um nome que duas tabelas já deixaram leva à que o deixou por último', async (t) => {
  const on = await moveOn(t)
  const sql = 'select nunota from silver.sankhya__notas'
  await on.proposed(sql)
  await on.proposed(sql, 'extras__venda')
  await on.folder('gold', 'metas')
  await on.folder('gold', 'compras')
  await on.moved('gold', 'venda', 'metas')
  await on.moved('gold', 'extras__venda', null)
  await on.moved('gold', 'venda', 'compras')

  const answered = await on.movedTo('gold', 'venda')

  assert.deepEqual([answered.statusCode, answered.json()], [200, { name: 'compras__venda' }])
})
