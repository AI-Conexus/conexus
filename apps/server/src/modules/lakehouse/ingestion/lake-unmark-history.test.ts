import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { LakeCopyRun } from '@conexus/contracts'
import { LakeTableName } from '@conexus/contracts'
import { codeOf, plantCompany } from '../../../platform/identity/test-library.ts'
import { call, personOn } from '../../../testing/test-hub.ts'
import { DAILY, EXCLUIDAS, finished, lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import { dayOf, urlOf as dayUrlOf } from './test-lake-day.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, read, runsOf } from './test-lake-list.ts'
import { again, closed, counted, given, rounds, urlOf } from './test-lake-rounds.ts'

// #2475: unmarking a table neither erases nor changes what already ran.

const THREE = ['sankhya__notas', 'sankhya__notas_excluidas', 'sankhya__parceiros']
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

/** A connection whose first round brought three rows of each of its three tables. */
async function copied(t: TestContext) {
  const on = await lakeCopyOn(t)
  const id = await on.linked()
  on.viewOf(await on.put(id, { tables: [NOTAS, PARCEIROS], ...DAILY }))
  await finished(on, id, THREE)
  return { on, id }
}

async function idOf(on: On, name: string) {
  return named(await listed(on), name).id
}

async function mark(on: On, connection: string, tables: (typeof NOTAS)[]) {
  on.viewOf(await on.put(connection, { tables, ...DAILY }))
  await on.hub.lakeRuns.idle()
}

/** Each round's rows read, and the tables it lists. */
function told(all: readonly LakeCopyRun[]) {
  return all.map(({ run, tables }) => ({
    read: run.outcome === 'RUNNING' ? null : run.read,
    tables: tables?.map((table) => table.name).toSorted() ?? null,
  }))
}

async function dayReads(on: On, who = on.ana) {
  const day = await dayOf(on, who, TODAY)
  return day.runs.flatMap((each) =>
    each.kind === 'copy' && each.run.outcome !== 'RUNNING' ? [each.run.read] : [],
  )
}

test('desmarcar uma de várias: dono e administrador leem as mesmas rodadas, com as linhas e o nome da que saiu', async (t) => {
  const { on, id } = await copied(t)
  const dora = await on.member('Dora', 'admin')
  const before = told(await rounds(on, id))
  assert.deepEqual(before, [{ read: 9, tables: THREE }])

  await mark(on, id, [NOTAS, EXCLUIDAS])

  for (const who of [on.ana, dora]) {
    assert.deepEqual(told(await rounds(on, id, who)), before)
    assert.deepEqual(await dayReads(on, who), [9])
  }
  const [round] = await rounds(on, id)
  const gone = round?.tables?.find((table) => table.name === PARCEIROS.name)
  assert.deepEqual([gone?.read, gone?.label['pt-BR']], [3, 'Parceiros (clientes e fornecedores)'])
})

test('desmarcar a única e marcar de novo: as rodadas de antes seguem listadas, e nenhuma promete nova tentativa sem cópia', async (t) => {
  const { on, id } = await copied(t)
  await again(on, id)
  const unreachable = { kind: 'ERROR', code: 'COPY_SOURCE_UNREACHABLE' } as const
  await closed(on, id, { ...unreachable, table: null, system: null }, [])

  await mark(on, id, [])

  assert.deepEqual(await on.rows('select 1 from copies.lake_copy'), [])
  const [failed, first] = await rounds(on, id)
  assert.ok(failed?.run.outcome === 'ERROR')
  assert.equal(failed.run.retryAt, null)
  assert.deepEqual(told([first].flatMap((each) => each ?? [])), [{ read: 9, tables: THREE }])
  const day = await dayOf(on, on.ana, TODAY)
  assert.deepEqual(
    day.runs.flatMap((each) => (each.kind === 'copy' ? [each.interval] : [])),
    [null, null],
  )

  await mark(on, id, [NOTAS])

  const after = await rounds(on, id)
  assert.equal(after.length, 3)
  assert.deepEqual(told(after.slice(2)), [{ read: 9, tables: THREE }])
})

test('o histórico da tabela desmarcada é só de dono e administrador: membro e desenvolvedor não sabem o nome, as linhas nem que houve, e outra empresa não acha', async (t) => {
  const { on, id } = await copied(t)
  const both = {
    kind: 'TABLES',
    tables: [await idOf(on, NOTAS.name), await idOf(on, PARCEIROS.name)],
  }
  const bia = await given(on, 'Bia', 'member', both)
  const davi = await given(on, 'Davi', 'developer', both)
  const eva = await personOn(on.hub, { name: 'Eva', email: 'eva@example.test' })
  const other = await plantCompany(on.hub.test, eva.id, 'Outra Empresa')
  for (const who of [bia, davi]) assert.deepEqual(await dayReads(on, who), [6])

  await mark(on, id, [NOTAS, EXCLUIDAS])

  for (const who of [bia, davi]) {
    assert.deepEqual(told(await rounds(on, id, who)), [{ read: 3, tables: [NOTAS.name] }])
    assert.deepEqual(await dayReads(on, who), [3])
    const bodies = [
      (await read(on, urlOf(on, id), who)).body,
      (await dayOf(on, who, TODAY)).body,
      (await on.get(id, who)).body,
    ].join()
    assert.doesNotMatch(bodies, /parceiros|Parceiros/)
  }
  for (const url of [urlOf(on, id), dayUrlOf(on, TODAY)]) {
    const answered = await read(on, url, eva)
    assert.deepEqual([answered.statusCode, codeOf(answered)], [404, 'NOT_FOUND'], url)
  }
  const own = await read(on, `/api/companies/${other}/data-runs?day=${TODAY}`, eva)
  assert.doesNotMatch(own.body, /sankhya/)

  await mark(on, id, [])

  for (const who of [bia, davi]) {
    assert.deepEqual(await rounds(on, id, who), [])
    assert.deepEqual(await dayReads(on, who), [])
    assert.equal(on.viewOf(await on.get(id, who)).lastRun, null)
  }
  assert.equal((await rounds(on, id)).length, 1)
})

test('quem não lê o lago inteiro não sabe de rodada anterior às tabelas que lê, nem de rodada só de outra', async (t) => {
  const on = await lakeCopyOn(t)
  const id = await on.linked()
  on.viewOf(await on.put(id, { tables: [PARCEIROS], ...DAILY }))
  await finished(on, id, [PARCEIROS.name])
  await again(on, id)
  const table = LakeTableName.parse(PARCEIROS.name)
  await closed(on, id, { kind: 'ERROR', code: 'COPY_SOURCE_REFUSED', table, system: null }, [])
  await mark(on, id, [])
  await mark(on, id, [NOTAS])
  await finished(on, id, ['sankhya__notas', 'sankhya__notas_excluidas'])
  const notas = { kind: 'TABLES', tables: [await idOf(on, NOTAS.name)] }
  const bia = await given(on, 'Bia', 'member', notas)

  async function herOwn() {
    const theirs = await rounds(on, id, bia)
    const last = on.viewOf(await on.get(id, bia)).lastRun
    assert.deepEqual(told(theirs), [{ read: 3, tables: [NOTAS.name] }])
    assert.deepEqual(await dayReads(on, bia), [3])
    const counted = (await dayOf(on, bia, TODAY)).hours.reduce(
      (sum, at) => sum + at.ok + at.failed,
      0,
    )
    assert.equal(counted, 1)
    assert.equal(last?.id, theirs[0]?.run.id)
  }
  await herOwn()
  assert.equal((await rounds(on, id)).length, 3)

  // A newer round of a table she does not read is neither in her list nor her last round.
  await mark(on, id, [NOTAS, EXCLUIDAS, PARCEIROS])
  await finished(on, id, [PARCEIROS.name])
  await herOwn()
  assert.equal((await rounds(on, id)).length, 4)
})

test('quem não lê tabela nenhuma da ligação não faz o Hub perguntar nada da rodada à AWS', async (t) => {
  let asked = 0
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      progress: (...of) => {
        asked += 1
        return real.progress(...of)
      },
    }),
  })
  const id = await on.linked()
  await mark(on, id, [NOTAS])
  const bia = await on.member('Bia', 'member')

  assert.equal(on.viewOf(await on.get(id, bia)).lastRun, null)
  assert.equal(asked, 0)
  on.viewOf(await on.get(id))
  assert.ok(asked > 0, 'the open round is asked about for who reads it')
})

test('o nome fica livre e a tabela nova não herda o histórico da antiga', async (t) => {
  const { on, id } = await copied(t)
  const old = await idOf(on, PARCEIROS.name)
  await again(on, id)
  const system = { status: 500, code: 'ANTIGA', message: 'resposta da tabela antiga' }
  const table = LakeTableName.parse(PARCEIROS.name)
  const stop = { kind: 'ERROR', code: 'COPY_SOURCE_REFUSED', table, system } as const
  await closed(on, id, stop, [counted(NOTAS, 3)])
  await mark(on, id, [NOTAS, EXCLUIDAS])

  await mark(on, id, [NOTAS, EXCLUIDAS, PARCEIROS])
  await finished(on, id, [PARCEIROS.name])

  const marked = named(await listed(on), PARCEIROS.name)
  assert.notEqual(marked.id, old)
  assert.deepEqual(
    (await runsOf(on, marked)).map((run) => run.outcome),
    ['COMPLETE'],
  )
  // The old round also brought notes, so the member who reads them and the new table is told of it.
  const both = { kind: 'TABLES', tables: [await idOf(on, NOTAS.name), marked.id] }
  const bia = await given(on, 'Bia', 'member', both)
  const theirs = await rounds(on, id, bia)
  const failed = theirs.find((each) => each.run.outcome === 'ERROR')
  assert.ok(failed?.run.outcome === 'ERROR')
  assert.deepEqual(
    [
      failed.run.failedTable,
      failed.run.hiddenTable,
      failed.run.system,
      failed.tables?.map((each) => each.name),
    ],
    [null, true, null, [NOTAS.name]],
  )
  const mine = (await rounds(on, id)).find((each) => each.run.outcome === 'ERROR')
  assert.ok(mine?.run.outcome === 'ERROR')
  assert.equal(mine.run.system?.message, system.message)
})

// A save that takes the copy while a start is on its way leaves no round behind.
test('uma rodada não abre quando a cópia sai no meio do início', async (t) => {
  const meanwhile: { takeCopy?: () => Promise<unknown> } = {}
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      // The start's pass over the left parameters runs after it read the copy and before it opens.
      deleteRun: async (...asked) => {
        await meanwhile.takeCopy?.()
        return real.deleteRun(...asked)
      },
    }),
  })
  const id = await on.linked()
  on.viewOf(await on.put(id, { tables: [NOTAS], ...DAILY }))
  await finished(on, id, ['sankhya__notas', 'sankhya__notas_excluidas'])
  await on.rows('update copies.lake_run set parameter_left = true')
  meanwhile.takeCopy = () => on.rows('delete from copies.lake_copy where connection_id = $1', [id])

  const answered = await on.run(id)

  assert.deepEqual([answered.statusCode, codeOf(answered)], [404, 'NOT_FOUND'], answered.body)
  assert.deepEqual(await on.rows('select 1 from copies.lake_run where ended_at is null'), [])
})

test('desligar a conexão segue apagando o histórico dela, mesmo o de tabelas já desmarcadas', async (t) => {
  const { on, id } = await copied(t)
  await mark(on, id, [])

  const left = await call(on.hub, on.ana, 'DELETE', `${on.base}/${id}`)

  assert.equal(left.statusCode, 200, left.body)
  assert.deepEqual(
    await on.rows(
      `select (select count(*) from copies.lake_run)::int as runs,
              (select count(*) from copies.lake_table_run)::int as rows`,
    ),
    [{ runs: 0, rows: 0 }],
  )
})

/** The schema as the image before this migration had it, over the rows already there. */
const BEFORE = [
  'drop trigger lake_table_run_of_company on copies.lake_table_run',
  'drop function copies.lake_table_run_of_company()',
  'drop trigger lake_run_needs_copy on copies.lake_run',
  'drop function copies.lake_run_needs_copy()',
  'alter table copies.lake_table_run drop column table_name, drop column source_table, drop column table_label',
  'alter table copies.lake_table drop column marked_at',
  `alter table copies.lake_table_run add constraint lake_table_run_table_fkey
     foreign key (company_id, table_id) references copies.lake_table (company_id, id) on delete cascade`,
  `alter table copies.lake_run drop constraint lake_run_connection_fkey,
     add constraint lake_run_copy_fkey foreign key (company_id, connection_id)
     references copies.lake_copy (company_id, connection_id) on delete cascade`,
]

test('a migração num banco cheio dá a cada linha o nome, a origem e o rótulo, e à tabela a data da marcação, ou a da cópia quando ela não tem', async (t) => {
  const { on } = await copied(t)
  // A table marked before the Hub kept its date has none.
  await on.rows(
    `update copies.lake_table set created_at = null, created_by = null where name = 'sankhya__notas'`,
  )
  function kept() {
    return on.rows(
      `select r.table_name, r.source_table, r.table_label, t.marked_at = coalesce(t.created_at, c.created_at) as since_mark,
              t.created_at is null as undated
       from copies.lake_table_run r
       join copies.lake_table t on t.id = r.table_id
       join copies.lake_copy c on c.connection_id = t.connection_id
       order by r.table_name`,
    )
  }
  const written = await on.rows(
    `select table_name, source_table, table_label from copies.lake_table_run order by table_name`,
  )
  for (const statement of BEFORE) await on.rows(statement)

  const folder = new URL('../../../../migrations/', import.meta.url)
  const name = (await readdir(folder)).find((each) => each.endsWith('_lake_run_history'))
  await on.rows(await readFile(new URL(`${name}/migration.sql`, folder), 'utf8'))

  assert.equal(written.length, 3)
  assert.deepEqual(
    await kept(),
    written.map((row) => ({
      ...row,
      since_mark: true,
      undated: row.table_name === 'sankhya__notas',
    })),
  )
})
