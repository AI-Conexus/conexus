import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ConnectionId,
  LAKE_COPY_TABLES_MAX,
  LakeTablesOfConnection,
  SourceTableId,
} from '@conexus/hub-api'
import { call } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import {
  counts,
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  nextDueOf,
  PARCEIROS,
  PRODUTOS,
  runsOf,
  wholeOf,
} from './test-lake-copy.ts'
import { discovering } from './test-lake-database.ts'

test('gravar a cópia: a linha, o relógio e a primeira rodada, inteira; o mesmo conjunto não muda nada', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const put = await on.put(connection, { tables: [NOTAS], interval: '24h', startDate: null })
  const view = on.viewOf(put)
  const marked = view.tables.find((table) => table.source === 'TGFCAB')
  assert.equal(marked?.copy.kind, 'MARKED')
  assert.equal(marked?.copy.kind === 'MARKED' ? marked.copy.name : '', 'sankhya__notas')
  assert.equal(view.interval, '24h')

  const [copy] = await on.rows(
    `select connector_id, interval, start_date, created_at from copies.lake_copy where connection_id = $1`,
    [connection],
  )
  assert.equal(copy?.connector_id, 'sankhya')
  assert.equal(copy?.start_date, null)
  const [table] = await on.rows(
    `select name, source_table, label, jsonb_array_length(columns)::int as columns from copies.lake_table where connection_id = $1`,
    [connection],
  )
  assert.equal(table?.name, 'sankhya__notas')
  assert.equal(table?.source_table, 'TGFCAB')
  assert.equal(table?.label, 'Notas e pedidos', 'the lake keeps the Portuguese label')
  assert.equal(table?.columns, 450, 'the dictionary gave the columns')

  assert.ok((await nextDueOf(on, connection)) instanceof Date, 'the next round has its time')
  await on.hub.lakeRuns.idle()
  const [run, ...more] = await runsOf(on, connection)
  assert.deepEqual(more, [], 'the first round started')
  assert.deepEqual(
    wholeOf(on, run?.id),
    { sankhya__notas: true, sankhya__notas_excluidas: true },
    'the first load is whole',
  )

  const before = await counts(on)
  const again = await on.put(connection, {
    tables: [NOTAS, EXCLUIDAS],
    interval: '24h',
    startDate: null,
  })
  assert.equal(again.statusCode, 200, again.body)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(await counts(on), before, 'the same set changes nothing')
  const [same] = await on.rows(
    `select name from copies.lake_table where connection_id = $1 order by name`,
    [connection],
  )
  assert.equal(same?.name, 'sankhya__notas')

  const manual = await on.linked('Filial')
  const filial = { source: 'TGFCAB', name: 'sankhya__filial_notas' }
  assert.equal(
    (await on.put(manual, { tables: [filial], interval: 'MANUAL', startDate: null })).statusCode,
    200,
  )
  assert.equal(await nextDueOf(on, manual), null, 'MANUAL has no next time')
  await on.hub.lakeRuns.idle()
  assert.equal((await runsOf(on, manual)).length, 1, 'but the first round starts')

  const empty = await on.linked('Vazia')
  assert.equal(on.viewOf(await on.put(empty, { tables: [], ...DAILY })).interval, null)
  assert.deepEqual(
    (await on.rows(`select 1 from copies.lake_copy where connection_id = $1`, [empty])).length,
    0,
  )
})

test('gravar a cópia: as recusas não gravam nada', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const before = await counts(on)
  const refused: [object, number, string][] = [
    [
      { tables: [{ source: 'NAO_EXISTE', name: 'sankhya__x' }], ...DAILY },
      422,
      'COPY_TABLE_NOT_DECLARED',
    ],
    [{ tables: [{ ...NOTAS, name: 'Sankhya Notas' }], ...DAILY }, 422, 'COPY_NAME_INVALID'],
    [{ tables: [NOTAS], interval: '24h', startDate: '2999-01-01' }, 422, 'COPY_START_DATE_INVALID'],
    [{ tables: [NOTAS], interval: '5m', startDate: null }, 400, 'REQUEST_MALFORMED'],
  ]
  for (const [body, status, code] of refused) {
    const answered = await on.put(connection, body)
    assert.deepEqual([answered.statusCode, codeOf(answered)], [status, code], JSON.stringify(body))
  }
  const bia = await on.member('Bia', 'member')
  const forbidden = await on.put(connection, { tables: [NOTAS], ...DAILY }, bia)
  assert.deepEqual([forbidden.statusCode, codeOf(forbidden)], [404, 'NOT_FOUND'])
  const noRun = await on.run(connection, {}, bia)
  assert.deepEqual([noRun.statusCode, codeOf(noRun)], [404, 'NOT_FOUND'])
  assert.deepEqual(await counts(on), before)
})

test('gravar a cópia: sem lago pronto, 409 e nada grava', async (t) => {
  const on = await lakeCopyOn(t, { noLake: true })
  const connection = await on.linked()
  const before = await counts(on)
  const refused = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'COPY_LAKE_NOT_READY'])
  assert.deepEqual(await counts(on), before)
  assert.deepEqual(on.viewOf(await on.get(connection)).lake, { kind: 'NOT_READY' })
})

test('o lago em ready é lido de novo na AWS: a pilha que sumiu recusa a marca (T.19)', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.ok(on.stack !== undefined && on.stacks !== undefined)
  assert.equal((await on.stacks.remove(on.where, on.stack)).kind, 'DONE')
  for (let read = 0; read < 2; read += 1) await on.stacks.status(on.where, on.stack)
  const [row] = await on.rows(`select state from lake.company_lake`)
  assert.equal(row?.state, 'ready', 'the row still says ready')
  const before = await counts(on)
  const refused = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'COPY_LAKE_NOT_READY'])
  assert.deepEqual(await counts(on), before)
})

test('um lago de receita anterior recusa a cópia sem tarefa: marcar, Rodar agora e o relógio', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  await on.rows(`update lake.company_lake set template = repeat('a', 64)`)
  const before = await counts(on)
  const marked = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.deepEqual([marked.statusCode, codeOf(marked)], [409, 'COPY_LAKE_NOT_READY'])
  assert.deepEqual(await counts(on), before)

  await on.rows(`update lake.company_lake set template = $1`, [on.config.aws.templateVersion])
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  await on.rows(`update copies.lake_run set ended_at = now(), outcome = 'COMPLETE'`)
  await on.rows(`update lake.company_lake set template = repeat('a', 64)`)
  const tasks = on.aws.tasks().length

  const asked = await on.run(connection)
  assert.deepEqual([asked.statusCode, codeOf(asked)], [409, 'COPY_LAKE_NOT_READY'])
  const scope = { kind: 'COMPANY', companyId: on.companyId, personId: null } as const
  const clock = await on.hub.lakeRuns.iniciarRodada(scope, ConnectionId.parse(connection), 'CLOCK')
  assert.deepEqual(clock, { kind: 'LAKE_OUTDATED' })
  await on.hub.lakeRuns.idle()
  assert.equal(on.aws.tasks().length, tasks, 'no task starts')
  const skipped = on.hub.lines.filter((line) => line.message === 'COPY_RUN_SKIPPED')
  assert.deepEqual(
    skipped.map((line) => [Object(line.fields).cause, Object(line.fields).reason]),
    [
      ['NOW', 'LAKE_OUTDATED'],
      ['CLOCK', 'LAKE_OUTDATED'],
    ],
  )
})

test('o nome: fora do padrão, fixo depois de marcado, repetido e a corrida pelo índice', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked('Matriz')
  const invalid = [
    'notas',
    'sankhya__',
    'sankhya_notas',
    'sankhya__notas_',
    'sankhya___notas',
    'sankhya__a__b__c',
    'Sankhya_notas',
    'outro_sankhya_notas',
    'sankhya notas',
    `sankhya__${'a'.repeat(60)}`,
  ]
  for (const name of invalid) {
    const answered = await on.put(connection, { tables: [{ source: 'TGFCAB', name }], ...DAILY })
    assert.deepEqual([answered.statusCode, codeOf(answered)], [422, 'COPY_NAME_INVALID'], name)
  }
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  const fixed = await on.put(connection, {
    tables: [{ source: 'TGFCAB', name: 'sankhya__outra' }],
    ...DAILY,
  })
  assert.deepEqual([fixed.statusCode, codeOf(fixed)], [409, 'COPY_NAME_FIXED'])
  const twice = await on.put(connection, {
    tables: [NOTAS, { source: 'TGFPAR', name: 'sankhya__notas' }],
    ...DAILY,
  })
  assert.deepEqual([twice.statusCode, codeOf(twice)], [409, 'COPY_NAME_TAKEN'])

  const [one, two] = [await on.linked('Norte'), await on.linked('Sul')]
  const race = { tables: [{ source: 'TGFPAR', name: 'sankhya__clientes' }], ...DAILY }
  const answers = await Promise.all([on.put(one, race), on.put(two, race)])
  assert.deepEqual(answers.map((each) => each.statusCode).sort(), [200, 409])
  const loser = answers.find((each) => each.statusCode === 409)
  assert.ok(loser !== undefined)
  assert.equal(codeOf(loser), 'COPY_NAME_TAKEN')
  const [named] = await on.rows(
    `select count(*)::int as n from copies.lake_table where name = 'sankhya__clientes'`,
  )
  assert.equal(named?.n, 1)
  const [copies] = await on.rows(`select count(*)::int as n from copies.lake_copy`)
  assert.equal(copies?.n, 2, 'the loser left no copy')
})

test('desmarcar: as tabelas da AWS saem primeiro e a linha depois; com rodada aberta, 409; a última leva a cópia e o relógio', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  on.aws.seedTables(
    'raw/sankhya__notas',
    'bronze/sankhya__notas',
    'raw/sankhya__parceiros',
    'bronze/sankhya__parceiros',
    'silver/sankhya__notas',
    'gold/sankhya__notas',
  )

  const open = await on.put(connection, { tables: [PARCEIROS], ...DAILY })
  assert.deepEqual([open.statusCode, codeOf(open)], [409, 'COPY_RUN_OPEN'])
  assert.equal(on.aws.tables().length, 6, 'nothing dropped under an open round')

  await finished(on, connection, ['sankhya__notas', 'sankhya__parceiros'])
  assert.equal((await on.put(connection, { tables: [PARCEIROS], ...DAILY })).statusCode, 200)
  assert.deepEqual(on.aws.tables().sort(), [
    'bronze/sankhya__parceiros',
    'gold/sankhya__notas',
    'raw/sankhya__parceiros',
  ])
  const [left] = await on.rows(`select name from copies.lake_table where connection_id = $1`, [
    connection,
  ])
  assert.equal(left?.name, 'sankhya__parceiros')

  assert.equal((await on.put(connection, { tables: [], ...DAILY })).statusCode, 200)
  assert.deepEqual(on.aws.tables(), ['gold/sankhya__notas'])
  assert.equal((await on.rows(`select 1 from copies.lake_copy`)).length, 0)
  assert.equal(await nextDueOf(on, connection), null)
})

test('a AWS fora ao marcar: 503 e nada muda', async (t) => {
  const on = await lakeCopyOn(t, {
    stacks: (real) => ({ ...real, status: async () => ({ kind: 'NO_ANSWER' }) }),
  })
  const connection = await on.linked()
  const before = await counts(on)
  const answered = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.deepEqual([answered.statusCode, codeOf(answered)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.deepEqual(await counts(on), before)
})

test('um banco só com tabelas descobertas grava a primeira escolha com o intervalo padrão', async (t) => {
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
