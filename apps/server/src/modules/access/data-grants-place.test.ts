import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../platform/identity/test-library.ts'
import { call } from '../../testing/test-hub.ts'
import { moveOn } from '../lakehouse/transformation/test-table-move.ts'

// What a lake write says its author had open (card #2429): one place, and only while it is the same.

test('o acesso dado num lugar grava só aquele lugar, e só enquanto ele é o que foi aberto', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')
  const id = await on.silverId()
  const model = await on.proposed('select nunota from silver.sankhya__notas')
  const carla = await on.member('Carla', 'member')
  const to = { kind: 'PERSON', personId: carla.id }
  const url = `/api/companies/${on.companyId}/data-grants/lake`
  function save(body: object) {
    return call(on.hub, on.ana, 'PATCH', url, { to, ...body })
  }
  async function refused(body: object) {
    const answered = await save(body)
    return [answered.statusCode, answered.statusCode === 204 ? 'written' : codeOf(answered)]
  }
  async function written(body: object) {
    const answered = await save(body)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function rows() {
    const found = await on.rows('select on_kind, folder, lake_table_id from access.data_grant')
    return found.map((row) => row.on_kind)
  }
  const nothing = { kind: 'NONE' }
  const table = { kind: 'TABLE', layer: 'silver', id, name: 'sankhya__notas' }
  const onlyTable = { kind: 'TABLES', tables: [id] }
  const give = { from: { silver: nothing }, set: { silver: onlyTable } }
  const wholeLayer = { from: { silver: nothing }, set: { silver: { kind: 'LAYER' } } }

  // A table named and the layer written, and a screen that says nothing of what it had open.
  assert.deepEqual(await refused({ place: table, ...wholeLayer }), [400, 'REQUEST_MALFORMED'])
  assert.deepEqual(await refused(wholeLayer), [400, 'REQUEST_MALFORMED'])
  const alsoBronze = {
    from: { ...give.from, bronze: nothing },
    set: { ...give.set, bronze: { kind: 'LAYER' } },
  }
  assert.deepEqual(await refused({ place: table, ...alsoBronze }), [400, 'REQUEST_MALFORMED'])

  // The table moves after the person opened it, and a folder they named is not there.
  await on.moved('silver', 'sankhya__notas', 'vendas')
  assert.deepEqual(await refused({ place: table, ...give }), [412, 'WRITE_STALE'])
  const gone = { kind: 'FOLDER', layer: 'silver', folder: 'compras' }
  const giveGone = { kind: 'FOLDERS', folders: ['compras'], tables: [] }
  assert.deepEqual(
    await refused({ place: gone, from: { silver: nothing }, set: { silver: giveGone } }),
    [412, 'WRITE_STALE'],
  )
  assert.deepEqual(await rows(), [])

  // Under the name it has now it is given; the old screen's "Tirar" takes nothing.
  const now = { ...table, name: 'vendas__notas' }
  await written({ place: now, ...give })
  const take = { from: { silver: onlyTable }, set: { silver: nothing } }
  assert.deepEqual(await refused({ place: table, ...take }), [412, 'WRITE_STALE'])
  assert.deepEqual(await rows(), ['LAKE_TABLE'])
  await written({ place: now, ...take })
  assert.deepEqual(await rows(), [])

  // A folder that is there is given.
  const folder = { kind: 'FOLDER', layer: 'silver', folder: 'vendas' }
  const giveFolder = { kind: 'FOLDERS', folders: ['vendas'], tables: [] }
  await written({ place: folder, from: { silver: nothing }, set: { silver: giveFolder } })
  assert.deepEqual(await rows(), ['FOLDER'])

  // A gold model is named the same way.
  const mark = { kind: 'MODELS', models: [model.id] }
  const giveModel = { from: { gold: nothing }, set: { gold: mark } }
  const venda = { kind: 'TABLE', layer: 'gold', id: model.id, name: 'venda' }
  assert.deepEqual(await refused({ place: { ...venda, name: 'outro' }, ...giveModel }), [
    412,
    'WRITE_STALE',
  ])
  await written({ place: venda, ...giveModel })
})

test('salvar o acesso inteiro não acrescenta pasta que sumiu, e a que a pessoa já tem fica', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  const carla = await on.member('Carla', 'member')
  const url = `/api/companies/${on.companyId}/data-grants/lake`
  function folders(...names: string[]) {
    return { kind: 'FOLDERS', folders: names, tables: [] }
  }
  function save(from: object, set: object) {
    const body = { to: { kind: 'PERSON', personId: carla.id }, place: { kind: 'LAKE' } }
    return call(on.hub, on.ana, 'PATCH', url, { ...body, from, set })
  }
  const gone = await save({ silver: { kind: 'NONE' } }, { silver: folders('compras') })
  assert.deepEqual([gone.statusCode, codeOf(gone)], [412, 'WRITE_STALE'])

  const given = await save({ silver: { kind: 'NONE' } }, { silver: folders('vendas') })
  assert.equal(given.statusCode, 204, given.body)
  await on.rows(`delete from copies.lake_folder where path = 'vendas'`)
  await on.folder('silver', 'rh')

  const kept = await save({ silver: folders('vendas') }, { silver: folders('rh', 'vendas') })
  assert.equal(kept.statusCode, 204, kept.body)
})
