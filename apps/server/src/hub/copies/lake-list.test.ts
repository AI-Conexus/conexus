import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { grantsOf, NO_LAKE, usesOn } from '../access/test-grants.ts'
import { companyForVersions, folder, plantLakeTable, send } from '../apps/test-versions.ts'
import { ANA_OWNER, call, personOn } from '../identity/test-hub.ts'
import { codeOf, memberOn } from '../identity/test-library.ts'
import { DAILY, EXCLUIDAS, finished, lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import { listed, named, read, runsOf, SINCE, Summaries, twoConnections } from './test-lake-list.ts'

const BIA = { name: 'Bia Souza', email: 'bia@example.test' }

test('a lista de Dados: agrupada pela ligação, inclui a descrição do kit e os dados da cópia', async (t) => {
  const on = await lakeCopyOn(t)
  const { matriz } = await twoConnections(on)
  const tables = await listed(on)
  assert.deepEqual(
    tables.map((table) => [table.connection.name, table.name]),
    [
      ['Filial', 'sankhya__filial_notas'],
      ['Filial', 'sankhya__filial_notas_excluidas'],
      ['Matriz', 'sankhya__notas'],
      ['Matriz', 'sankhya__notas_excluidas'],
      ['Matriz', 'sankhya__origens'],
      ['Matriz', 'sankhya__parceiros'],
    ],
    'grouped by connection',
  )
  const notas = named(tables, 'sankhya__notas')
  assert.deepEqual([notas.connection.id, notas.connection.connector], [matriz, 'sankhya'])
  assert.deepEqual([notas.source, notas.interval, notas.rows], ['TGFCAB', '24h', 3])
  assert.deepEqual(notas.label, { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' })
  const declared = on.viewOf(await on.get(matriz)).tables.find((table) => table.source === 'TGFCAB')
  assert.ok(declared?.description)
  assert.deepEqual(notas.description, declared.description)
  assert.deepEqual(notas.mode, { kind: 'CHANGED', column: 'DTALTER', registry: false })
  assert.equal(notas.startDate, SINCE, 'the date limits this table')
  assert.equal(notas.columns.length, 450)
  assert.equal(notas.lastRun?.outcome, 'COMPLETE')
  assert.ok(notas.next !== null && !Number.isNaN(Date.parse(notas.next)), 'the clock says when')
  const origens = tables.find((table) => table.name === 'sankhya__origens')
  assert.deepEqual([origens?.startDate, origens?.mode], [null, { kind: 'FULL' }])
  const manual = tables.find((table) => table.name === 'sankhya__filial_notas')
  assert.deepEqual([manual?.interval, manual?.next], ['MANUAL', null], 'MANUAL has no clock')
})

test('a lista de Dados: a rodada aberta é RUNNING e as linhas são as da última completa', async (t) => {
  const on = await lakeCopyOn(t)
  const { matriz } = await twoConnections(on)
  assert.equal((await on.run(matriz)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const open = (await listed(on)).find((table) => table.name === 'sankhya__notas')
  assert.deepEqual([open?.lastRun?.outcome, open?.rows], ['RUNNING', 3])
})

test('as rodadas de uma tabela: as da ligação que a levaram, com as contagens e o whole dela', async (t) => {
  const on = await lakeCopyOn(t)
  const { matriz } = await twoConnections(on)
  assert.equal((await on.run(matriz)).statusCode, 202)
  await finished(on, matriz, ['sankhya__notas'])
  await on.rows(
    `update copies.lake_table_run set read = 9, written = 7, whole = false
     where table_id = (select id from copies.lake_table where name = 'sankhya__notas')
       and run_id = (select id from copies.lake_run where connection_id = $1 order by started_at desc limit 1)`,
    [matriz],
  )
  const tables = await listed(on)
  const notas = await runsOf(on, named(tables, 'sankhya__notas'))
  const counts = notas.map((run) =>
    run.outcome === 'COMPLETE' ? [run.whole, run.read, run.written] : [run.outcome],
  )
  assert.deepEqual(
    counts,
    [
      [false, 9, 7],
      [true, 3, 3],
    ],
    'newest first, the table`s own counts',
  )
  assert.equal((await runsOf(on, named(tables, 'sankhya__parceiros'))).length, 1)
  assert.equal((await runsOf(on, named(tables, 'sankhya__filial_notas'))).length, 1)
})

test('as rodadas de uma tabela: a máquina da rodada vai com ela, na lista e nas rodadas; a rodada sem medida leva null', async (t) => {
  const on = await lakeCopyOn(t)
  const { matriz } = await twoConnections(on)
  assert.equal((await on.run(matriz)).statusCode, 202)
  const machine = {
    allocated: { vcpu: 1, memoryMib: 2048 },
    peak: { vcpu: 0.97, memoryMib: 771 },
    everySeconds: 5,
    samples: [
      [0.4, 300],
      [0.97, 771],
    ] satisfies [number, number][],
  }
  await finished(on, matriz, ['sankhya__notas'], machine)
  const tables = await listed(on)
  const notas = named(tables, 'sankhya__notas')
  assert.deepEqual(notas.lastRun?.outcome === 'COMPLETE' && notas.lastRun.machine, machine)
  const runs = await runsOf(on, notas)
  assert.deepEqual(
    runs.map((run) => run.outcome === 'COMPLETE' && run.machine),
    [machine, null],
    'newest first; the first round had no measure',
  )
})

test('a lista de Dados: quem não lê a ligação não vê a tabela', async (t) => {
  const on = await lakeCopyOn(t)
  const url = `/api/companies/${on.companyId}/lake-tables`
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas'], undefined, 6_100_000)
  const [row] = await on.rows(`select id from copies.lake_table`)
  assert.ok(row !== undefined)

  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  for (const path of [url, `${url}/${row.id}/runs`]) {
    const refused = await read(on, path, stranger)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'], path)
    assert.equal(refused.body.includes('sankhya__notas'), false, 'nothing of the table leaks')
    assert.equal(refused.body.includes(ANA_OWNER.name), false, 'nor its creator')
    assert.equal(refused.body.includes('6100000'), false, 'nor its size')
  }
  const member = await on.member('Bia', 'member')
  assert.equal((await read(on, url, member)).statusCode, 200, 'every member reads')
  const unknown = await read(on, `${url}/00000000-0000-4000-8000-000000000001/runs`)
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'NOT_FOUND'])
})

test('a lista de Dados: a tabela desmarcada some na próxima leitura, com as rodadas dela', async (t) => {
  const on = await lakeCopyOn(t)
  const url = `/api/companies/${on.companyId}/lake-tables`
  const connection = await on.linked()
  assert.equal(
    (await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS], ...DAILY })).statusCode,
    200,
  )
  on.aws.seedTables(
    'raw/sankhya__notas',
    'bronze/sankhya__notas',
    'raw/sankhya__parceiros',
    'bronze/sankhya__parceiros',
  )
  await finished(on, connection, [
    'sankhya__notas',
    'sankhya__notas_excluidas',
    'sankhya__parceiros',
  ])
  const before = Summaries.parse((await read(on, url)).json())
  assert.equal(before.length, 3)
  const gone = before.find((table) => table.name === 'sankhya__notas')
  assert.ok(gone !== undefined)

  assert.equal((await on.put(connection, { tables: [PARCEIROS], ...DAILY })).statusCode, 200)
  const after = Summaries.parse((await read(on, url)).json())
  assert.deepEqual(
    after.map((table) => table.name),
    ['sankhya__parceiros'],
  )
  const runs = await read(on, `${url}/${gone.id}/runs`)
  assert.deepEqual([runs.statusCode, codeOf(runs)], [404, 'NOT_FOUND'])
})

test('a lista de Dados: a tabela cuja origem o kit deixou de declarar sai da lista com uma linha de falha, e a lista responde', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked('Matriz')
  assert.equal(
    (await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS], ...DAILY })).statusCode,
    200,
  )
  const [row] = await on.rows(
    `update copies.lake_table set source_table = 'TGFZZZ' where name = 'sankhya__parceiros' returning id`,
  )
  const tables = await listed(on)
  assert.deepEqual(
    tables.map((table) => table.name),
    ['sankhya__notas', 'sankhya__notas_excluidas'],
  )
  const said = on.hub.errors.filter(({ message }) => message === 'COPY_TABLE_UNDECLARED')
  assert.deepEqual(
    said.map(({ fields }) => fields),
    [{ companyId: on.companyId, connectionId: connection, tableId: row?.id }],
  )
})

test('as três portas do lago nascem fechadas: quem não administra vê só as tabelas que lhe deram, e a camada abre a tabela criada depois', async (t) => {
  const on = await lakeCopyOn(t)
  const url = `/api/companies/${on.companyId}/lake-tables`
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, EXCLUIDAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas', 'sankhya__notas_excluidas'])
  const [notas] = await on.rows(`select id from copies.lake_table where name = 'sankhya__notas'`)
  assert.ok(notas !== undefined)
  const bia = await on.member('Bia', 'member')
  const runsUrl = `${url}/${notas.id}/runs`
  function doors() {
    return Promise.all([read(on, url, bia), read(on, runsUrl, bia), on.get(connection, bia)])
  }

  const [list, runs, ofConnection] = await doors()
  assert.deepEqual(Summaries.parse(list.json()), [], 'the list shows no table')
  assert.deepEqual([runs.statusCode, codeOf(runs)], [404, 'NOT_FOUND'])
  assert.deepEqual(on.viewOf(ofConnection).tables, [], 'the connection shows no table')
  assert.equal((await listed(on)).length, 2, 'the owner reads every table without a grant')

  const grants = grantsOf(on.hub, on.companyId)
  const toBia = { kind: 'PERSON', personId: bia.id }
  const only = { ...NO_LAKE, bronze: { kind: 'TABLES', tables: [notas.id] } }
  assert.equal((await grants.lake(on.ana, toBia, only)).statusCode, 204)
  const [granted, grantedRuns, grantedConnection] = await doors()
  assert.deepEqual(
    Summaries.parse(granted.json()).map((table) => table.name),
    ['sankhya__notas'],
  )
  assert.equal(grantedRuns.statusCode, 200, grantedRuns.body)
  assert.deepEqual(
    on.viewOf(grantedConnection).tables.map((table) => table.source),
    [NOTAS.source],
  )

  // The layer opens what is copied after the grant; the table alone does not.
  const after = { tables: [NOTAS, EXCLUIDAS, PARCEIROS], ...DAILY }
  assert.equal((await on.put(connection, after)).statusCode, 200)
  await finished(on, connection, [
    'sankhya__notas',
    'sankhya__notas_excluidas',
    'sankhya__parceiros',
  ])
  async function names() {
    return Summaries.parse((await read(on, url, bia)).json()).map((table) => table.name)
  }
  assert.deepEqual(await names(), ['sankhya__notas'])
  const layer = { ...NO_LAKE, bronze: { kind: 'LAYER' } }
  assert.equal((await grants.lake(on.ana, toBia, layer)).statusCode, 204)
  assert.deepEqual(await names(), [
    'sankhya__notas',
    'sankhya__notas_excluidas',
    'sankhya__parceiros',
  ])

  // A table that leaves takes its grants with it, with no line of its own.
  assert.equal((await grants.lake(on.ana, toBia, only)).statusCode, 204)
  await on.rows('delete from copies.lake_table where id = $1', [notas.id])
  assert.deepEqual(await on.rows('select * from access.data_grant'), [])
})

test('tratado e negocio não abrem a camada current', async (t) => {
  const on = await companyForVersions(t)
  const { tableId, connectionId } = await plantLakeTable(on, 'sankhya__notas', ['nunota'])
  const notas = { alias: 'notas', table: 'sankhya__notas', columns: ['nunota'] }
  await send(on, on.ana, folder({ data: [notas] }))
  const modelId = randomUUID()
  await on.hub.test.asOwner(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
      values ($1, $2, 'venda', '', $3, now())`,
    [modelId, on.companyId, on.ana.id],
  )
  const bia = await memberOn(on.hub, on.companyId, BIA, 'developer')
  await on.give(bia)
  const grants = grantsOf(on.hub, on.companyId)
  async function granted(lake: object) {
    const toBia = { kind: 'PERSON', personId: bia.id }
    const answered = await grants.lake(on.ana, toBia, { ...NO_LAKE, ...lake })
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function listedIds() {
    const answered = await call(on.hub, bia, 'GET', `/api/companies/${on.companyId}/lake-tables`)
    assert.equal(answered.statusCode, 200, answered.body)
    return Summaries.parse(answered.json()).map((table) => table.id)
  }
  const closed = { empresas: false, buscarParceiros: false, lancarPedido: false }
  for (const [label, lake] of [
    ['a camada tratado', { silver: { kind: 'LAYER' } }],
    ['uma tabela de tratado', { silver: { kind: 'TABLES', tables: [tableId] } }],
    ['a camada negocio', { gold: { kind: 'LAYER' } }],
    ['um modelo', { gold: { kind: 'MODELS', models: [modelId] } }],
  ] as const) {
    await granted(lake)
    assert.deepEqual(await listedIds(), [], label)
    const sent = await send(on, bia, folder({ data: [notas] }))
    assert.equal(Object(sent.preview).code, 'NOT_IN_ROLE', `${label}: ${sent.raw}`)
    if ('gold' in lake) {
      const who = { companyId: on.companyId, connectionId, person: bia, role: 'developer' } as const
      assert.deepEqual(await usesOn(on.hub, who), closed, label)
    }
  }
  await granted({ bronze: { kind: 'LAYER' } })
  assert.deepEqual(await listedIds(), [tableId], 'the current layer opens it')
})

async function sankhyaHas(on: Awaited<ReturnType<typeof lakeCopyOn>>, table: string, tem: boolean) {
  const url = `http://sankhya.test/__teste/dicionario/${table}`
  const body = JSON.stringify({ tem })
  assert.equal((await on.fake.handle(new Request(url, { method: 'POST', body }))).status, 200)
}

test('a lista de Dados diz o que falta: a lista com a mãe e a leitura de domingo, a tabela comum, e nada quando volta', async (t) => {
  const on = await lakeCopyOn(t)
  await sankhyaHas(on, EXCLUIDAS.source, false)
  await sankhyaHas(on, PARCEIROS.source, false)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  await finished(on, connection, [NOTAS.name])
  const tables = [NOTAS, EXCLUIDAS, PARCEIROS]
  async function missing() {
    const found = await listed(on)
    return [NOTAS, EXCLUIDAS, PARCEIROS].map((table) => named(found, table.name).missing)
  }
  const parent = { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' }
  const list = { kind: 'LIST', parent }
  assert.deepEqual(await missing(), [null, { ...list, weekly: true }, { kind: 'TABLE' }])
  assert.equal(named(await listed(on), EXCLUIDAS.name).lastRun, null)

  assert.equal((await on.put(connection, { tables, ...DAILY, fullRead: 'OFF' })).statusCode, 200)
  assert.deepEqual((await missing())[1], { ...list, weekly: false }, 'the Sunday read is off')
  const manual = { tables, interval: 'MANUAL', startDate: null, fullRead: 'WEEKLY' }
  assert.equal((await on.put(connection, manual)).statusCode, 200)
  assert.deepEqual((await missing())[1], { ...list, weekly: false }, 'MANUAL has no Sunday read')

  await sankhyaHas(on, EXCLUIDAS.source, true)
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(await missing(), [null, null, { kind: 'TABLE' }], 'back, still owing its read')
})
