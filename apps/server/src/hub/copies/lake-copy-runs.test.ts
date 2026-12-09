import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeRun, LakeTableSummary } from '@conexus/hub-api'
import { LakeCopyRun, LakeRunId, LakeTableName } from '@conexus/hub-api'
import { z } from 'zod'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { personOn } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import { DAILY, lakeCopyOn, NOTAS, PARCEIROS, PRODUTOS, runsOf } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, read, runsOf as tableRunsOf } from './test-lake-list.ts'
import { written } from './test-lake-progress.ts'

type Close = Parameters<On['hub']['lakeRuns']['closeLakeRun']>[1]
type RunEnd = Close['end']
type RunTableCounts = Close['tables'][number]

function urlOf(on: On, connection: string) {
  return `${on.base}/${connection}/lake-copy/runs`
}

async function rounds(on: On, connection: string, who = on.ana) {
  const answered = await read(on, urlOf(on, connection), who)
  assert.equal(answered.statusCode, 200, answered.body)
  return z.array(LakeCopyRun).parse(answered.json())
}

async function opened(on: On, name: string, tables: (typeof NOTAS)[]) {
  const connection = await on.linked(name)
  assert.equal((await on.put(connection, { tables, ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  return connection
}

async function openRun(on: On, connection: string) {
  await on.hub.lakeRuns.idle()
  const row = (await runsOf(on, connection)).at(-1)
  assert.ok(row !== undefined)
  return LakeRunId.parse(row.id)
}

async function closed(
  on: On,
  connection: string,
  end: RunEnd,
  tables: RunTableCounts[],
): Promise<void> {
  const run = await openRun(on, connection)
  await on.hub.lakeRuns.closeLakeRun(on.at, { run, end, tables, cause: 'RESULT', machine: null })
}

async function again(on: On, connection: string) {
  assert.equal((await on.run(connection)).statusCode, 202)
}

function counted(table: typeof NOTAS, read: number, startedAt?: string, endedAt?: string) {
  const name = LakeTableName.parse(table.name)
  const counts = { name, read, written: read, rounded: 0, rows: read, whole: true }
  return { ...counts, startedAt: startedAt ?? null, endedAt: endedAt ?? null }
}

const T1 = '2026-12-06T17:01:00.000Z'
const T2 = '2026-12-06T17:03:00.000Z'
const UNREACHABLE = {
  kind: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  table: LakeTableName.parse(PARCEIROS.name),
  system: null,
} as const

function seen(round: LakeCopyRun | undefined) {
  return round?.tables?.map((table) => [table.name, table.state, table.read])
}

test('as rodadas da ligação, a mais nova primeiro: cada tabela fechada diz copiada, com erro, parou no meio ou não chegou; sem horas não se sabe; sem resultado não há tabelas', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS, PRODUTOS])
  // An image that says no time: a failure, then a whole round.
  await closed(on, matriz, UNREACHABLE, [counted(NOTAS, 3), counted(PARCEIROS, 2)])
  await again(on, matriz)
  await closed(on, matriz, { kind: 'COMPLETE' }, [counted(NOTAS, 3), counted(PARCEIROS, 2)])
  await again(on, matriz)
  await closed(on, matriz, UNREACHABLE, [
    counted(NOTAS, 48_210, T1, T2),
    counted(PARCEIROS, 24_904, T2),
    counted(PRODUTOS, 0),
  ])
  await again(on, matriz)
  await closed(on, matriz, { kind: 'INTERRUPTED' }, [
    counted(NOTAS, 10, T1, T2),
    counted(PARCEIROS, 4, T2),
    counted(PRODUTOS, 0),
  ])
  await again(on, matriz)
  const lost = { kind: 'ERROR', code: 'COPY_TASK_LOST', table: null, system: null } as const
  await closed(on, matriz, lost, [])

  const [swept, stopped, failed, old, oldFailed] = await rounds(on, matriz)
  assert.deepEqual([swept?.run.outcome, swept?.tables], ['ERROR', null])
  assert.deepEqual(seen(stopped), [
    ['sankhya_notas', 'COPIED', 10],
    ['sankhya_parceiros', 'STOPPED', 4],
    ['sankhya_produtos', 'NOT_REACHED', null],
  ])
  assert.deepEqual(seen(failed), [
    ['sankhya_notas', 'COPIED', 48_210],
    ['sankhya_parceiros', 'FAILED', 24_904],
    ['sankhya_produtos', 'NOT_REACHED', null],
  ])
  const first = failed?.tables?.[0]
  assert.deepEqual([first?.startedAt, first?.endedAt], [T1, T2])
  assert.ok(failed?.run.outcome === 'ERROR')
  assert.deepEqual([failed.run.read, failed.run.failedTable], [73_114, 'sankhya_parceiros'])
  assert.deepEqual(seen(old), [
    ['sankhya_notas', null, 3],
    ['sankhya_parceiros', null, 2],
  ])
  assert.deepEqual(seen(oldFailed), [
    ['sankhya_notas', null, 3],
    ['sankhya_parceiros', 'FAILED', 2],
  ])
})

test('os totais de uma leitura inteira chegam à rodada fechada, e a tabela sem eles diz null', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const totals = { before: 40, after: 41, lake: 40 }
  await closed(on, matriz, { kind: 'COMPLETE' }, [
    { ...counted(NOTAS, 40), totals },
    counted(PARCEIROS, 2),
  ])

  const [round] = await rounds(on, matriz)

  assert.deepEqual(
    round?.tables?.map((table) => table.totals),
    [totals, null],
  )
})

test('a rodada aberta diz onde cada tabela está, com as horas que a tarefa disse', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const [queued] = await rounds(on, matriz)
  assert.equal(queued?.run.outcome, 'RUNNING')
  assert.deepEqual(seen(queued), [
    ['sankhya_notas', 'QUEUED', null],
    ['sankhya_parceiros', 'QUEUED', null],
  ])
  const run = await openRun(on, matriz)
  on.aws.silenceObjects({ gets: 100 })
  assert.deepEqual(seen((await rounds(on, matriz))[0]), [
    ['sankhya_notas', null, null],
    ['sankhya_parceiros', null, null],
  ])
  on.aws.silenceObjects({ gets: 0 })
  written(on, run, [
    ['sankhya_notas', 'COPYING', 30_000, T1, null],
    ['sankhya_parceiros', 'QUEUED', 0],
  ])
  const [open] = await rounds(on, matriz)
  const [notas] = open?.tables ?? []
  assert.deepEqual(
    [notas?.state, notas?.read, notas?.startedAt, notas?.endedAt],
    ['COPYING', 30_000, T1, null],
  )
})

test('as rodadas recusam quem não é da empresa e a ligação que não existe; o membro vê só as tabelas que lhe deram, sem o nome, a contagem nem a resposta das outras', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  await closed(
    on,
    matriz,
    { ...UNREACHABLE, system: { status: 503, code: null, message: 'segredo da tabela' } },
    [counted(NOTAS, 7, T1, T2), counted(PARCEIROS, 24_904, T2)],
  )
  const bare = await on.linked('Sem cópia')
  assert.deepEqual(await rounds(on, bare), [])

  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  for (const [who, connection] of [
    [stranger, matriz],
    [on.ana, '00000000-0000-4000-8000-000000000001'],
  ] as const) {
    const refused = await read(on, urlOf(on, connection), who)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  }

  const bia = await on.member('Bia', 'member')
  const [none] = await rounds(on, matriz, bia)
  assert.deepEqual(none?.tables, [])

  const [notas] = await on.rows(`select id from copies.lake_table where name = $1`, [NOTAS.name])
  const only = { ...NO_LAKE, current: { kind: 'TABLES', tables: [notas?.id] } }
  const grants = grantsOf(on.hub, on.companyId)
  const granted = await grants.lake(on.ana, { kind: 'PERSON', personId: bia.id }, only)
  assert.equal(granted.statusCode, 204)
  const answered = await read(on, urlOf(on, matriz), bia)
  assert.equal(/parceiros|24904|segredo/.test(answered.body), false, answered.body)
  const [mine] = await rounds(on, matriz, bia)
  assert.deepEqual(seen(mine), [['sankhya_notas', 'COPIED', 7]])
  assert.ok(mine?.run.outcome === 'ERROR')
  assert.deepEqual([mine.run.read, mine.run.failedTable, mine.run.system], [7, null, null])
})

const SECRET = { status: 403, code: null, message: 'segredo da tabela' } as const

function stopped(run: LakeRun | null | undefined) {
  assert.ok(run?.outcome === 'ERROR')
  return [run.failedTable, run.hiddenTable, run.system?.message ?? null]
}

async function given(on: On, name: string, role: 'member' | 'developer', current: object) {
  const person = await on.member(name, role)
  const to = { kind: 'PERSON', personId: person.id }
  const grants = grantsOf(on.hub, on.companyId)
  const answered = await grants.lake(on.ana, to, { ...NO_LAKE, current })
  assert.equal(answered.statusCode, 204, answered.body)
  return person
}

/** The last round of the copy in each of the four reads, and every body they answered. */
async function fourReads(on: On, connection: string, notas: LakeTableSummary, who: On['ana']) {
  const list = await listed(on, who)
  const own = await tableRunsOf(on, notas, who)
  const [round] = await rounds(on, connection, who)
  const ofConnection = await on.get(connection, who)
  const view = on.viewOf(ofConnection)
  const marked = view.tables.find((table) => table.source === NOTAS.source)?.copy
  assert.ok(marked?.kind === 'MARKED')
  const tables = `/api/companies/${on.companyId}/lake-tables`
  const urls = [tables, `${tables}/${notas.id}/runs`, urlOf(on, connection)]
  const bodies = await Promise.all(urls.map(async (url) => (await read(on, url, who)).body))
  const runs = [named(list, NOTAS.name).lastRun, own[0], round?.run, view.lastRun, marked.lastRun]
  return {
    stops: runs.map(stopped),
    total: view.lastRun?.outcome === 'ERROR' ? view.lastRun.read : null,
    body: [ofConnection.body, ...bodies].join('\n'),
  }
}

function inEveryRead(stop: unknown[]) {
  return Array(5).fill(stop)
}

test('a falha de uma rodada nas quatro leituras: o nome e a resposta só a quem lê a tabela onde parou; sem tabela, a resposta só a quem administra; o total só das tabelas lidas', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const refused = { ...UNREACHABLE, code: 'COPY_SOURCE_REFUSED', system: SECRET } as const
  await closed(on, matriz, refused, [counted(NOTAS, 7), counted(PARCEIROS, 24_904)])
  const tables = await listed(on)
  const notas = named(tables, NOTAS.name)
  const both = [notas.id, named(tables, PARCEIROS.name).id]
  const onlyNotas = { kind: 'TABLES', tables: [notas.id] }
  const bia = await given(on, 'Bia', 'member', onlyNotas)
  const caio = await given(on, 'Caio', 'developer', onlyNotas)
  const duda = await given(on, 'Duda', 'developer', { kind: 'TABLES', tables: both })
  const eva = await given(on, 'Eva', 'member', { kind: 'LAYER' })
  function asked(who: On['ana']) {
    return fourReads(on, matriz, notas, who)
  }

  for (const who of [on.ana, duda, eva]) {
    const answered = await asked(who)
    assert.deepEqual(answered.stops, inEveryRead([PARCEIROS.name, false, SECRET.message]))
    assert.equal(answered.total, 24_911)
  }
  const unread = /sankhya_parceiros|TGFPAR|24904|24911|segredo/
  for (const who of [bia, caio]) {
    const answered = await asked(who)
    assert.deepEqual(answered.stops, inEveryRead([null, true, null]), 'só Notas')
    assert.equal(answered.total, 7, 'só Notas')
    assert.equal(unread.test(answered.body), false, answered.body)
  }

  await again(on, matriz)
  await closed(on, matriz, { ...refused, table: null }, [])
  assert.deepEqual((await asked(on.ana)).stops, inEveryRead([null, false, SECRET.message]))
  for (const who of [bia, duda, eva]) {
    assert.deepEqual((await asked(who)).stops, inEveryRead([null, false, null]))
  }
  const after = (await asked(bia)).body
  assert.equal(unread.test(after), false, after)
})

test('a tabela onde parou que saiu da cópia fica só com quem administra, mesmo quando outra ligação passa a usar o nome dela', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const refused = { ...UNREACHABLE, code: 'COPY_SOURCE_REFUSED', system: SECRET } as const
  await closed(on, matriz, refused, [counted(NOTAS, 7), counted(PARCEIROS, 24_904)])
  const notas = named(await listed(on), NOTAS.name)
  const eva = await given(on, 'Eva', 'member', { kind: 'LAYER' })
  const bia = await given(on, 'Bia', 'member', { kind: 'TABLES', tables: [notas.id] })
  assert.equal((await on.put(matriz, { tables: [NOTAS], ...DAILY })).statusCode, 200)

  const told = inEveryRead([PARCEIROS.name, false, SECRET.message])
  assert.deepEqual((await fourReads(on, matriz, notas, on.ana)).stops, told)
  for (const who of [bia, eva]) {
    const answered = await fourReads(on, matriz, notas, who)
    assert.deepEqual(answered.stops, inEveryRead([null, true, null]))
  }

  await opened(on, 'Filial', [PARCEIROS])
  const reused = named(await listed(on), PARCEIROS.name)
  const both = { kind: 'TABLES', tables: [notas.id, reused.id] }
  const grants = grantsOf(on.hub, on.companyId)
  const to = { kind: 'PERSON', personId: bia.id }
  assert.equal((await grants.lake(on.ana, to, { ...NO_LAKE, current: both })).statusCode, 204)
  const answered = await fourReads(on, matriz, notas, bia)
  assert.deepEqual(answered.stops, inEveryRead([null, true, null]))
  assert.equal(answered.body.includes(SECRET.message), false, answered.body)
})

const QTDNEG = {
  name: 'QTDNEG',
  from: { type: 'bigint', decimal: null },
  to: { type: 'numeric', decimal: { precision: 12, scale: 2 } },
} as const

function changedOf(run: LakeRun | null | undefined) {
  assert.ok(run?.outcome === 'ERROR')
  return run.changedColumn
}

test('a coluna que mudou de tipo fica na rodada e chega às quatro leituras só para quem lê a tabela onde parou', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const changed = {
    kind: 'ERROR',
    code: 'COPY_COLUMN_TYPE_CHANGED',
    table: LakeTableName.parse(PARCEIROS.name),
    system: null,
    column: QTDNEG,
  } as const
  await closed(on, matriz, changed, [counted(NOTAS, 7, T1, T2), counted(PARCEIROS, 0, T2)])
  const [stored] = await on.rows(
    `select changed_column, changed_from, changed_to from copies.lake_run where connection_id = $1`,
    [matriz],
  )
  assert.deepEqual(stored, {
    changed_column: 'QTDNEG',
    changed_from: QTDNEG.from,
    changed_to: QTDNEG.to,
  })

  const tables = await listed(on)
  const notas = named(tables, NOTAS.name)
  const bia = await given(on, 'Bia', 'member', { kind: 'TABLES', tables: [notas.id] })
  const reads = async (who: On['ana']) => {
    const list = await listed(on, who)
    const own = await tableRunsOf(on, notas, who)
    const [round] = await rounds(on, matriz, who)
    const view = on.viewOf(await on.get(matriz, who))
    const marked = view.tables.find((table) => table.source === NOTAS.source)?.copy
    assert.ok(marked?.kind === 'MARKED')
    const runs = [named(list, NOTAS.name).lastRun, own[0], round?.run, view.lastRun, marked.lastRun]
    return runs.map(changedOf)
  }
  assert.deepEqual(await reads(on.ana), inEveryRead(QTDNEG))
  assert.deepEqual(await reads(bia), inEveryRead(null), 'Bia does not read Parceiros')

  await again(on, matriz)
  await closed(on, matriz, { ...UNREACHABLE, table: null }, [])
  const [newest] = await rounds(on, matriz)
  assert.equal(changedOf(newest?.run), null, 'another failure carries no column')
})

test('a rodada com o código novo e sem a coluna é recusada pelo banco', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const run = await openRun(on, matriz)
  const end = {
    kind: 'ERROR',
    code: 'COPY_COLUMN_TYPE_CHANGED',
    table: null,
    system: null,
  } as const
  await assert.rejects(
    on.hub.lakeRuns.closeLakeRun(on.at, { run, end, tables: [], cause: 'RESULT', machine: null }),
  )
})
