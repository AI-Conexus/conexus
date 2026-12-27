import assert from 'node:assert/strict'
import test from 'node:test'
import { LakeTableName, TableRef } from '@conexus/contracts'
import { renamedReads } from './public.ts'

const FROM = TableRef.parse({ layer: 'silver', table: 'pedidos' })
const TO = LakeTableName.parse('vendas__pedidos')

function renamed(sql: string) {
  return renamedReads(sql, FROM, TO)
}

test('a read with no alias takes the old name as one, so a column it qualifies still resolves', () => {
  assert.equal(
    renamed('select pedidos.id from silver.pedidos where pedidos.valor > 0'),
    'select pedidos.id from silver.vendas__pedidos AS pedidos where pedidos.valor > 0',
  )
  assert.equal(
    renamed('select "Pedidos".id from "silver"."Pedidos"'),
    'select "Pedidos".id from "silver"."vendas__pedidos" AS "Pedidos"',
  )
})

test('a read with an alias only changes the name, and so does each of several reads', () => {
  assert.equal(
    renamed('select p.id, q.id from silver.pedidos p join silver.pedidos as q on p.id = q.id'),
    'select p.id, q.id from silver.vendas__pedidos p join silver.vendas__pedidos as q on p.id = q.id',
  )
  assert.equal(
    renamed(
      'with a as (select * from silver.pedidos) select * from a union all select * from silver.pedidos',
    ),
    'with a as (select * from silver.vendas__pedidos AS pedidos) select * from a union all select * from silver.vendas__pedidos AS pedidos',
  )
})

test('nothing else changes: another area, a look-alike name, a string and a comment', () => {
  const sql =
    "select 'silver.pedidos' as origem -- silver.pedidos\nfrom bronze.pedidos b join silver.pedidos_itens i on b.id = i.id"
  assert.equal(renamed(sql), sql)
  assert.equal(
    renamed("select 'silver.pedidos' a from silver.pedidos -- silver.pedidos"),
    "select 'silver.pedidos' a from silver.vendas__pedidos AS pedidos -- silver.pedidos",
  )
})

test('a column written with its area and table refuses the rename, wherever it is', () => {
  assert.equal(renamed('select silver.pedidos.id from silver.pedidos'), null)
  assert.equal(renamed('select "silver" . "pedidos" . id from silver.pedidos'), null)
  assert.equal(
    renamed(
      'select 1 from silver.pedidos join gold.pedidos on silver.pedidos.id = gold.pedidos.id',
    ),
    null,
  )
})

test('the old name used elsewhere in the query does not refuse it: the alias is the name the read already had', () => {
  assert.equal(
    renamed('select 1 from silver.pedidos, gold.pedidos'),
    'select 1 from silver.vendas__pedidos AS pedidos, gold.pedidos',
  )
  assert.equal(
    renamed(
      'with pedidos as (select * from silver.pedidos), b as (select * from silver.itens pedidos) select * from pedidos, b',
    ),
    'with pedidos as (select * from silver.vendas__pedidos AS pedidos), b as (select * from silver.itens pedidos) select * from pedidos, b',
  )
})

test('a place where an alias is not valid SQL refuses the rename', () => {
  assert.equal(
    renamed("select * from silver.pedidos for timestamp as of timestamp '2026-01-01 00:00:00'"),
    null,
  )
})
