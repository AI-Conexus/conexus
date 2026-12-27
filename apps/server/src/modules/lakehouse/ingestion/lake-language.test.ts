import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { lakeCopyOn } from './test-lake-copy.ts'
import { listed, named, twoConnections } from './test-lake-list.ts'

test('a lista da ligação nos dois idiomas: o rótulo e a descrição de cada tabela do kit', async (t) => {
  const on = await lakeCopyOn(t)
  const view = on.viewOf(await on.get(await on.linked('Matriz')))
  const notas = view.tables.find((table) => table.source === 'TGFCAB')
  assert.deepEqual(notas?.label, { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' })
  assert.deepEqual(notas?.description, {
    'pt-BR':
      'Cabeçalho de toda nota e pedido do Sankhya: venda, compra, devolução e transferência. O tipo de cada uma vem em TIPMOV.',
    en: 'Header of every Sankhya invoice and order: sale, purchase, return and transfer. The type of each one is in TIPMOV.',
  })
})

test('a descrição da coluna: a que o conector declara vem nos dois idiomas, a do dicionário da origem é o mesmo texto nos dois', async (t) => {
  const on = await lakeCopyOn(t)
  await twoConnections(on)
  const connection = randomUUID()
  await on.rows(
    `insert into connectors.connection (id, company_id, connector_id, name, connector_version, state, sealed, key_id, linked_by, linked_at, attempt_key)
     values ($1, $2, 'hubspot', 'HubSpot', '1.0.0', 'ACTIVE', '\\x00', 'chave', $3, now(), $4)`,
    [connection, on.companyId, on.ana.id, randomUUID()],
  )
  await on.rows(
    `insert into copies.lake_copy (company_id, connector_id, connection_id, interval, created_at)
     values ($1, 'hubspot', $2, 'MANUAL', now())`,
    [on.companyId, connection],
  )
  await on.rows(
    `insert into copies.lake_table (id, company_id, connection_id, source_table, name, label, columns)
     values ($1, $2, $3, 'negocios', 'hubspot_negocios', 'Negócios', $4)`,
    [
      randomUUID(),
      on.companyId,
      connection,
      JSON.stringify([{ name: 'id', type: 'text', description: 'o texto que a cópia gravou' }]),
    ],
  )
  const tables = await listed(on)
  const deals = named(tables, 'hubspot_negocios')
  assert.deepEqual(deals.label, { 'pt-BR': 'Negócios', en: 'Deals' })
  assert.deepEqual(deals.columns[0]?.description, {
    'pt-BR': 'O id do negócio no HubSpot',
    en: 'The deal id in HubSpot',
  })
  const [stored] = await on.rows(
    `select columns->0 as first from copies.lake_table where name = 'sankhya__notas'`,
  )
  const first = Object(stored).first
  assert.deepEqual(named(tables, 'sankhya__notas').columns[0]?.description, {
    'pt-BR': first.description,
    en: first.description,
  })
  assert.equal(typeof first.description, 'string')
})
