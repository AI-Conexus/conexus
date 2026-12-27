import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { LakeCatalog, LakeFolder } from '@conexus/contracts'
import pg from 'pg'
import { codeOf } from '../../../platform/identity/test-library.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { call, personOn, post } from '../../../testing/test-hub.ts'
import { grantsOf, NO_LAKE } from '../../access/test-grants.ts'
import { plantRun, treatmentOn } from '../transformation/test-treatment.ts'

async function catalogOn(t: TestContext) {
  const on = await treatmentOn(t)
  const company = `/api/companies/${on.companyId}`
  function ask(who: Person) {
    return call(on.hub, who, 'GET', `${company}/lake-catalog`)
  }
  async function catalog(who: Person = on.ana) {
    const answered = await ask(who)
    assert.equal(answered.statusCode, 200, answered.body)
    return { body: answered.body, ...LakeCatalog.parse(answered.json()) }
  }
  async function mark(who: Person, lake: object) {
    const to = { kind: 'PERSON', personId: who.id }
    const answered = await grantsOf(on.hub, on.companyId).lake(on.ana, to, { ...NO_LAKE, ...lake })
    assert.equal(answered.statusCode, 204, answered.body)
  }
  function names(tables: LakeCatalog['tables']) {
    return tables.map(({ layer, name }) => `${layer}.${name}`).sort()
  }
  return { ...on, ask, catalog, mark, names }
}

test('o catálogo por concessão: o dono lê tudo, o membro só o que lhe deram, quem é de fora não existe', async (t) => {
  const on = await catalogOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')

  const owner = await on.catalog()
  assert.ok(on.names(owner.tables).includes('bronze.sankhya__notas'))
  assert.ok(on.names(owner.tables).includes('silver.sankhya__notas'))
  assert.ok(on.names(owner.tables).includes('gold.venda'))
  assert.ok(owner.folders.some((f) => f.layer === 'silver' && f.path === 'sankhya'))

  const member = await on.member('Bia', 'member')
  const none = await on.catalog(member)
  assert.deepEqual([none.tables, none.folders], [[], []])

  const [notas] = await on.rows(`select id from copies.lake_table where name = 'sankhya__notas'`)
  await on.mark(member, { silver: { kind: 'TABLES', tables: [String(notas?.id)] } })
  const one = await on.catalog(member)
  assert.deepEqual(on.names(one.tables), ['silver.sankhya__notas'])
  assert.deepEqual(one.folders, [
    { layer: 'silver', path: LakeFolder.parse('sankhya'), createdAt: null },
  ])

  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  const outside = await on.ask(stranger)
  assert.deepEqual([outside.statusCode, codeOf(outside)], [404, 'NOT_FOUND'])
})

test('a pasta que uma pessoa criou traz a hora, e a que vem do nome das tabelas não', async (t) => {
  const on = await catalogOn(t)
  const before = Date.now()
  const url = `/api/companies/${on.companyId}/lake-layers/silver/folders`
  const made = await post(on.hub, on.ana, url, { path: 'financeiro' })
  assert.equal(made.statusCode, 204, made.body)

  const silver = (await on.catalog()).folders.filter((folder) => folder.layer === 'silver')

  const [financeiro, sankhya] = silver
  assert.deepEqual([financeiro?.path, sankhya?.path], ['financeiro', 'sankhya'])
  assert.ok(Math.abs(Date.parse(String(financeiro?.createdAt)) - before) < 60_000)
  assert.equal(sankhya?.createdAt, null)
})

test('o catálogo sem o que é do tratamento: nem proposta, versão, SQL, testes ou rodada', async (t) => {
  const on = await catalogOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  const { body } = await on.catalog()
  for (const key of ['proposal', 'active', 'versions', 'tests', 'lastRun', 'sql', 'readBy']) {
    assert.ok(!body.includes(`"${key}"`), key)
  }
})

test('o frescor do tratamento: a tabela retida traz a hora da última rodada que a construiu', async (t) => {
  const on = await catalogOn(t)
  const [row] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(row?.lake_id)
  await plantRun(on, { lake, state: 'DONE', hours: 2, rows: 7 }, 'silver__sankhya__notas')
  await plantRun(
    on,
    { lake, state: 'DONE', hours: 1, rows: null, status: 'HELD' },
    'silver__sankhya__notas',
  )

  const table = (await on.catalog()).tables.find(
    (t) => t.layer === 'silver' && t.name === 'sankhya__notas',
  )
  assert.equal(table?.rows, 7)
  assert.equal(table?.freshness.kind, 'BUILD')
  if (table?.freshness.kind !== 'BUILD') return
  assert.equal(table.freshness.state, 'HELD')
  assert.ok(table.freshness.builtAt !== null)
  assert.ok(Date.parse(table.freshness.builtAt) < Date.parse(table.freshness.at))
})

test('a última escrita do tratamento: a rodada que falha depois não apaga a hora da que construiu', async (t) => {
  const on = await catalogOn(t)
  const [row] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(row?.lake_id)
  await plantRun(on, { lake, state: 'DONE', hours: 2, rows: 7 }, 'silver__sankhya__notas')
  const built = (await on.catalog()).tables.find(
    (t) => t.name === 'sankhya__notas' && t.layer === 'silver',
  )
  await plantRun(
    on,
    { lake, state: 'DONE', hours: 1, rows: null, status: 'FAILED' },
    'silver__sankhya__notas',
  )

  const table = (await on.catalog()).tables.find(
    (t) => t.name === 'sankhya__notas' && t.layer === 'silver',
  )
  assert.equal(typeof built?.writtenAt, 'string')
  assert.equal(table?.writtenAt, built?.writtenAt)
})

test('o Ouro ainda não aprovado: quem lê tratamentos o vê, o membro com a camada inteira não', async (t) => {
  const on = await catalogOn(t)
  const { id, version } = await on.proposed('select nunota from silver.sankhya__notas')
  const member = await on.member('Bia', 'member')
  await on.mark(member, { gold: { kind: 'LAYER' } })

  assert.ok(on.names((await on.catalog()).tables).includes('gold.venda'))
  assert.deepEqual((await on.catalog(member)).tables, [])

  await on.approved(id, version)
  assert.deepEqual(on.names((await on.catalog(member)).tables), ['gold.venda'])
})

// The size of a reading (#1755): the columns of every table are most of the lake's bytes, and the
// catalog shows none. Refused the column, the database answers only a reading that does not ask it.
test('o catálogo e as pastas não leem `columns` do banco', async (t) => {
  const on = await catalogOn(t)
  const [granted] = await on.rows(
    `select string_agg(quote_ident(attname), ', ') as names from pg_attribute
     where attrelid = 'copies.lake_table'::regclass and attnum > 0 and not attisdropped
       and attname <> 'columns'`,
  )
  await on.rows('revoke select on copies.lake_table from hub_company')
  await on.rows(`grant select (${String(granted?.names)}) on copies.lake_table to hub_company`)

  const { tables } = await on.catalog()
  const url = `/api/companies/${on.companyId}/lake-layers/bronze/folders`
  const folders = await call(on.hub, on.ana, 'GET', url)

  assert.ok(on.names(tables).includes('bronze.sankhya__notas'))
  assert.equal(folders.statusCode, 200, folders.body)
})

/** Every row the database answers from here on, as one text: what a reading takes from it (#1755). */
function answered(t: TestContext) {
  const rows: unknown[] = []
  const real = pg.Client.prototype.query
  t.mock.method(pg.Client.prototype, 'query', function (this: pg.Client, ...args: unknown[]) {
    const result: unknown = Reflect.apply(real, this, args)
    if (result instanceof Promise) void result.then((read) => rows.push(Object(read).rows))
    return result
  })
  return () => JSON.stringify(rows.splice(0))
}

test('as tratadas, a página da tabela e o catálogo tiram do banco só o que mostram', async (t) => {
  const on = await catalogOn(t)
  await on.copyEnded()
  for (const [table, column] of [
    ['sankhya__notas', 'fora_do_molde'],
    ['sankhya__parceiros', 'de_outra_tabela'],
  ])
    await on.rows(
      `update copies.lake_table set columns = columns || jsonb_build_array(
         jsonb_build_object('name', $2::text, 'type', 'text', 'description', null)) where name = $1`,
      [table, column],
    )
  await on.rows(
    `insert into copies.lake_run select (jsonb_populate_record(r, jsonb_build_object(
       'id', gen_random_uuid(), 'started_at', r.started_at - interval '1 day',
       'trace_parent', 'rodada-antiga'))).* from copies.lake_run r`,
  )
  const taken = answered(t)
  async function read(path: string) {
    const url = `/api/companies/${on.companyId}/${path}`
    const response = await call(on.hub, on.ana, 'GET', url)
    assert.equal(response.statusCode, 200, response.body)
    return taken()
  }

  const treated = await read('data/treated')
  const silver = await read('lake-layers/silver/tables/sankhya__notas')
  const bronze = await read('lake-layers/bronze/tables/sankhya__notas')
  const catalog = await read('lake-catalog')

  assert.ok(bronze.includes('fora_do_molde'), 'the reading of the database is seen')
  assert.ok(!treated.includes('fora_do_molde'), 'the treated list takes a column no mold shows')
  assert.ok(!silver.includes('fora_do_molde'), 'the silver page takes a column no mold shows')
  assert.ok(!bronze.includes('de_outra_tabela'), 'the table page takes another table’s columns')
  assert.ok(!catalog.includes('rodada-antiga'), 'the catalog takes a round older than the last')
})
