// Defect: saving one part of a copy loses what stands: a table the connector no longer declares, a
// stored copy above the limit, or a database's first choice (card #2350).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { LAKE_COPY_TABLES_MAX, LakeTablesOfConnection, SourceTableId } from '@conexus/contracts'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { call } from '../../../testing/test-hub.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import {
  counts,
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  PRODUTOS,
} from './test-lake-copy.ts'
import { discovering } from './test-lake-database.ts'

async function discovered(t: TestContext) {
  const on = await discovering(t)
  await on.ended(await on.started(), {
    kind: 'COMPLETE',
    tables: [
      {
        schema: 'public',
        table: 'vendas',
        source: SourceTableId.parse('public__vendas'),
        key: ['id'],
      },
    ],
  })
  return on
}

test('um banco só com tabelas descobertas grava a primeira escolha com o intervalo padrão', async (t) => {
  const on = await discovered(t)
  const read = await call(on.hub, on.ana, 'GET', `${on.base}/${on.id}/lake-tables`)
  const { saved } = LakeTablesOfConnection.parse(read.json())
  assert.deepEqual(saved, { tables: [], interval: null, startDate: null, fullRead: null })

  const marked = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, {
    from: { tables: [] },
    set: { tables: [{ source: 'public__vendas', name: 'postgresql__public_vendas' }] },
  })
  assert.equal(marked.statusCode, 200, marked.body)
  const view = LakeTablesOfConnection.parse(marked.json())
  assert.deepEqual([view.interval, view.fullRead], ['24h', 'WEEKLY'])
})

test('um banco só com tabelas descobertas aceita uma mudança só de intervalo', async (t) => {
  const on = await discovered(t)
  const changed = await call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, {
    from: { interval: null },
    set: { interval: '1h' },
  })
  assert.equal(changed.statusCode, 200, changed.body)
})

const NOTHING = { tables: [], interval: null, startDate: null }

/** The excluded list under a name the person typed. */
function listNamed(name: string) {
  return { source: EXCLUIDAS.source, name }
}

function listRows(on: LakeCopyOn, connection: string) {
  return on.rows(
    `select name from copies.lake_table where connection_id = $1 and source_table = 'TGFCAB_EXC'`,
    [connection],
  )
}

test('o nome digitado da lista de excluídos é o gravado, e um nome inválido é recusado sem gravar', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const before = await counts(on)
  const invalid = await on.put(connection, {
    tables: [NOTAS, listNamed('Nome Inválido!')],
    ...DAILY,
  })
  assert.deepEqual([invalid.statusCode, codeOf(invalid)], [422, 'COPY_NAME_INVALID'])
  assert.deepEqual(await counts(on), before)

  on.viewOf(
    await on.put(connection, { tables: [NOTAS, listNamed('sankhya__cancelamentos')], ...DAILY }),
  )
  assert.deepEqual(await listRows(on, connection), [{ name: 'sankhya__cancelamentos' }])
})

test('quem marca a mesma tabela depois, com outro nome de lista, é avisado em vez de receber 200', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  function marking(list: string) {
    return { from: NOTHING, set: { tables: [NOTAS, listNamed(list)], ...DAILY } }
  }
  on.viewOf(await on.send(connection, marking('sankhya__cancelamentos')))
  await finished(on, connection, [NOTAS.name, 'sankhya__cancelamentos'])

  const second = await on.send(connection, marking('sankhya__canceladas'))
  assert.deepEqual([second.statusCode, codeOf(second)], [412, 'WRITE_STALE'])
  on.viewOf(await on.send(connection, marking('sankhya__cancelamentos')))
  assert.deepEqual(await listRows(on, connection), [{ name: 'sankhya__cancelamentos' }])
})

test('uma tabela marcada que o conector deixou de declarar continua marcada depois de salvar outra coisa', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY }))
  await finished(on, connection, [
    'sankhya__notas',
    'sankhya__notas_excluidas',
    'sankhya__parceiros',
  ])
  // As after a kit that no longer declares the table: the row keeps a source nobody offers.
  await on.rows(
    `update copies.lake_table set source_table = 'TGFOLD' where source_table = 'TGFPAR'`,
  )

  const view = on.viewOf(await on.put(connection, { interval: '1h' }))
  assert.equal(view.interval, '1h')
  assert.equal(
    view.tables.some((table) => table.source === 'TGFOLD'),
    false,
  )
  assert.ok(view.saved.tables.some((table) => table.source === 'TGFOLD'))
  const sent = { tables: [...view.saved.tables, PRODUTOS] }
  on.viewOf(await on.put(connection, sent))
  const rows = await on.rows(
    `select source_table from copies.lake_table where source_table = 'TGFOLD'`,
  )
  assert.equal(rows.length, 1)
})

test('mais de 60 tabelas no pedido: 400; uma cópia guardada acima do limite continua lida', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS], ...DAILY }))
  await on.hub.lakeRuns.idle()
  const many = Array.from({ length: LAKE_COPY_TABLES_MAX + 1 }, (_, at) => ({
    source: `T${at}`,
    name: `sankhya__t${at}`,
  }))
  const before = await counts(on)
  const refused = await on.put(connection, { tables: many })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [400, 'REQUEST_MALFORMED'])
  assert.deepEqual(await counts(on), before)

  for (const { source, name } of many)
    await on.rows(
      `insert into copies.lake_table (id, company_id, connection_id, source_table, name, label, columns, created_at)
       values (gen_random_uuid(), $1, $2, $3, $4, $4, '[]', now())`,
      [on.companyId, connection, source, name],
    )
  assert.ok(on.viewOf(await on.get(connection)).saved.tables.length > LAKE_COPY_TABLES_MAX)
})
