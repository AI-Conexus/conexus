import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { LakeRunId, LakeTableName } from '@conexus/contracts'
import type { CopyTasks, LakeTables } from '../../../infra/aws/aws.ts'
import type { RunEnd } from './lake-close.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import { DAILY, EXCLUIDAS, lakeCopyOn, NOTAS, runsOf, wholeOf } from './test-lake-copy.ts'

export const LISTA = EXCLUIDAS.source

export async function inDictionary(
  fake: Pick<LakeCopyOn['fake'], 'handle'>,
  table: string,
  tem: boolean,
) {
  const request = new Request(`http://sankhya.test/__teste/dicionario/${table}`, {
    method: 'POST',
    body: JSON.stringify({ tem }),
  })
  assert.equal((await fake.handle(request)).status, 200)
}

/** The ports a test breaks once: the stopping point's delete and the task's start. */
function broken() {
  const forgotten: string[] = []
  const refuse = { forget: false, start: false }
  return {
    forgotten,
    refuse,
    tables: (real: LakeTables): LakeTables => ({
      ...real,
      forget: async (where, connection, table) => {
        if (refuse.forget) return { kind: 'REFUSED', code: 'AccessDenied' }
        forgotten.push(table)
        return real.forget(where, connection, table)
      },
    }),
    tasks: (real: CopyTasks): CopyTasks => ({
      ...real,
      start: async (where, asked) =>
        refuse.start ? { kind: 'REFUSED', code: 'AccessDenied' } : real.start(where, asked),
    }),
  }
}

export async function copyOn(t: TestContext) {
  const ports = broken()
  const on = await lakeCopyOn(t, { tables: ports.tables, tasks: ports.tasks })
  return { on, ports }
}

export async function newest(on: LakeCopyOn, connection: string) {
  await on.hub.lakeRuns.idle()
  const run = (await runsOf(on, connection)).at(-1)
  assert.ok(run !== undefined, 'the connection has a round')
  return LakeRunId.parse(run.id)
}

/** Rodar agora, and the round it opened. */
export async function ran(on: LakeCopyOn, connection: string) {
  const answered = await on.run(connection)
  assert.equal(answered.statusCode, 202, answered.body)
  return newest(on, connection)
}

type Close = Readonly<{ applied?: readonly string[]; held?: readonly string[]; end?: RunEnd }>

/** Closes a round as its task's result would, with each table applied or held back. */
export async function closed(
  on: LakeCopyOn,
  run: LakeRunId,
  { applied = [], held = [], end }: Close,
) {
  function counts(name: string, done: boolean) {
    return {
      name: LakeTableName.parse(name),
      read: 3,
      written: done ? 3 : 0,
      rounded: 0,
      rows: 3,
      whole: true,
      applied: done,
    }
  }
  await on.hub.lakeRuns.closeLakeRun(on.at, {
    run,
    end: end ?? { kind: 'COMPLETE' },
    tables: [
      ...applied.map((name) => counts(name, true)),
      ...held.map((name) => counts(name, false)),
    ],
    cause: 'RESULT',
  })
  await on.hub.treatment.idle()
}

export const UNREACHABLE: RunEnd = {
  kind: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  table: null,
  system: null,
}

/** A copy of these tables saved, and the round the save opened. */
export async function marked(on: LakeCopyOn, tables: readonly (typeof NOTAS)[]) {
  const connection = await on.linked()
  const put = await on.put(connection, { tables, ...DAILY })
  assert.equal(put.statusCode, 200, put.body)
  return { connection, first: await newest(on, connection) }
}

export async function statesOf(on: LakeCopyOn, connection: string) {
  const rows = await on.rows(
    `select source_table, source_state from copies.lake_table where connection_id = $1`,
    [connection],
  )
  return Object.fromEntries(rows.map((row) => [row.source_table, row.source_state]))
}

export async function tableOf(on: LakeCopyOn, connection: string, source: string) {
  const view = on.viewOf(await on.get(connection))
  const table = view.tables.find((each) => each.source === source)
  assert.ok(table !== undefined, source)
  return table
}

export function lastRunOf(table: Awaited<ReturnType<typeof tableOf>>) {
  assert.equal(table.copy.kind, 'MARKED')
  return table.copy.kind === 'MARKED' ? table.copy.lastRun : undefined
}

/** A copy whose removal list was missing and is back in the dictionary, no round run since. */
export async function owing(t: TestContext) {
  const { on, ports } = await copyOn(t)
  await inDictionary(on.fake, LISTA, false)
  const { connection, first } = await marked(on, [NOTAS])
  await closed(on, first, { applied: [NOTAS.name] })
  await inDictionary(on.fake, LISTA, true)
  return { on, ports, connection }
}

export async function stillOwed(
  on: LakeCopyOn,
  ports: ReturnType<typeof broken>,
  connection: string,
) {
  const forgotten = ports.forgotten.length
  const next = await ran(on, connection)
  assert.equal(wholeOf(on, next)[EXCLUIDAS.name], true)
  assert.deepEqual(ports.forgotten.slice(forgotten), [EXCLUIDAS.name])
}
