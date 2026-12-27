import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { DataRun } from '@conexus/contracts'
import { DataRuns } from '@conexus/contracts'
import type { On } from './test-lake-list.ts'
import { read } from './test-lake-list.ts'
import type { counted, RunEnd } from './test-lake-rounds.ts'
import { closed, openRun } from './test-lake-rounds.ts'

// The day's runs planted as the closes write them, and read back, for the tests of those reads.
type Counted = ReturnType<typeof counted>

export const DAY = '2026-12-10'

export function urlOf(on: On, day: string) {
  return `/api/companies/${on.companyId}/data-runs?day=${day}`
}

export async function dayOf(on: On, who = on.ana, day = DAY) {
  const answered = await read(on, urlOf(on, day), who)
  assert.equal(answered.statusCode, 200, answered.body)
  return { ...DataRuns.parse(answered.json()), body: answered.body }
}

export function shapeOf(run: DataRun) {
  if (run.kind === 'copy') return ['copy', run.connection.name, run.run.outcome, run.run.startedAt]
  return ['treatment', run.run.state, run.startedAt, run.models.map((model) => model.name)]
}

/** The hours that counted a run, as `[hour, ok, failed]`. */
export function countedHours(hours: readonly { ok: number; failed: number }[]) {
  return hours.flatMap((hour, at) =>
    hour.ok + hour.failed > 0 ? [[at, hour.ok, hour.failed]] : [],
  )
}

/** Closes the connection's open round as `end`, started at `at` and two minutes long. */
export async function ranAt(
  on: On,
  connection: string,
  end: RunEnd,
  at: string,
  tables: Counted[] = [],
) {
  const run = await openRun(on, connection)
  await closed(on, connection, end, tables)
  // A table is marked before the round that carries it: moving the round back moves the mark too.
  await on.rows(
    `update copies.lake_table set marked_at = least(marked_at, $2::timestamptz - interval '1 hour')
     where connection_id = $1`,
    [connection, at],
  )
  await on.rows(
    `update copies.lake_run set started_at = $2, ended_at = $2::timestamptz + interval '2 minutes' where id = $1`,
    [run, at],
  )
  return run
}

type Planted = Readonly<{
  state: 'STARTING' | 'DONE' | 'FAILED' | 'STOPPED'
  at: string
  models?: readonly Readonly<{ name: string; status: string; failure?: string; version?: string }>[]
  failure?: string
  stoppedBy?: string
}>

/** A treatment run of the company, with its tables, as the close writes them. */
export async function treated(on: On, run: Planted) {
  const id = randomUUID()
  const open = run.state === 'STARTING'
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, failure, stopped_by, started_at, ended_at)
     values ($1, $2, 'lago', 'NOW', $3, '[]', 1, $4, $5, $6, case when $7 then null else $6::timestamptz + interval '5 minutes' end)`,
    [id, on.companyId, run.state, run.failure ?? null, run.stoppedBy ?? null, run.at, open],
  )
  for (const model of run.models ?? [])
    await on.rows(
      `insert into treatment.model_run (run_id, company_id, name, version_id, status, rows, failure)
       values ($1, $2, $3, $4, $5, case when $5 = 'BUILT' then 3 end, $6)`,
      [id, on.companyId, model.name, model.version ?? null, model.status, model.failure ?? null],
    )
  return id
}

export async function goldVersion(on: On) {
  const [model, version] = [randomUUID(), randomUUID()]
  await on.rows(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
     values ($1, $2, 'venda', '', $3, now())`,
    [model, on.companyId, on.ana.id],
  )
  await on.rows(
    `insert into treatment.version (id, model_id, company_id, number, sql, inputs, hash, proposed_by, proposed_at)
     values ($1, $2, $3, 1, 'select 1', '[]', repeat('c', 64), $4, now())`,
    [version, model, on.companyId, on.ana.id],
  )
  return version
}
