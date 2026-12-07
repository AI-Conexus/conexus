import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeCopyRun, LakeRunId, LakeTableName } from '@conexus/hub-api'
import { z } from 'zod'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { personOn } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import { DAILY, lakeCopyOn, NOTAS, PARCEIROS, PRODUTOS, runsOf } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { read } from './test-lake-list.ts'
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
