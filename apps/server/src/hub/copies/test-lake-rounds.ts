import assert from 'node:assert/strict'
import { LakeCopyRun, LakeRunId, LakeTableName } from '@conexus/contracts'
import { z } from 'zod'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import type { NOTAS } from './test-lake-copy.ts'
import { DAILY, runsOf } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { read } from './test-lake-list.ts'

// A connection's rounds as the Hub's close leaves them, and the four reads that show them.

type Close = Parameters<On['hub']['lakeRuns']['closeLakeRun']>[1]
export type RunEnd = Close['end']
type RunTableCounts = Close['tables'][number]

export function urlOf(on: On, connection: string) {
  return `${on.base}/${connection}/lake-copy/runs`
}

export async function rounds(on: On, connection: string, who = on.ana) {
  const answered = await read(on, urlOf(on, connection), who)
  assert.equal(answered.statusCode, 200, answered.body)
  return z.array(LakeCopyRun).parse(answered.json())
}

export async function opened(on: On, name: string, tables: (typeof NOTAS)[]) {
  const connection = await on.linked(name)
  assert.equal((await on.put(connection, { tables, ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  return connection
}

export async function openRun(on: On, connection: string) {
  await on.hub.lakeRuns.idle()
  const row = (await runsOf(on, connection)).at(-1)
  assert.ok(row !== undefined)
  return LakeRunId.parse(row.id)
}

export async function closed(
  on: On,
  connection: string,
  end: RunEnd,
  tables: RunTableCounts[],
): Promise<void> {
  const run = await openRun(on, connection)
  await on.hub.lakeRuns.closeLakeRun(on.at, { run, end, tables, cause: 'RESULT', machine: null })
}

export async function again(on: On, connection: string) {
  assert.equal((await on.run(connection)).statusCode, 202)
}

/** A table's counts in a closed round; `applied` says the lake took its pass whole, as the task's result does. */
export function counted(
  table: typeof NOTAS,
  read: number,
  startedAt?: string,
  endedAt?: string,
  applied = false,
) {
  const name = LakeTableName.parse(table.name)
  const counts = { name, read, written: read, rounded: 0, rows: read, whole: true, applied }
  return { ...counts, startedAt: startedAt ?? null, endedAt: endedAt ?? null }
}

export const T1 = '2026-12-06T17:01:00.000Z'
export const T2 = '2026-12-06T17:03:00.000Z'

export async function given(on: On, name: string, role: 'member' | 'developer', current: object) {
  const person = await on.member(name, role)
  const to = { kind: 'PERSON', personId: person.id }
  const grants = grantsOf(on.hub, on.companyId)
  const answered = await grants.lake(on.ana, to, { ...NO_LAKE, bronze: current })
  assert.equal(answered.statusCode, 204, answered.body)
  return person
}

export function inEveryRead(stop: unknown) {
  return Array(5).fill(stop)
}
