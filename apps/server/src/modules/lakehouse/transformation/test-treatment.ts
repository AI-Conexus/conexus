import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import {
  ProposedTreatment,
  TreatedTables,
  TreatmentModel,
  TreatmentRunId,
  VersionView,
} from '@conexus/contracts'
import { z } from 'zod'
import { runResultKey, treatSpecKey } from '../../../infra/aws/aws.ts'
import { stateBucketName } from '../../../infra/aws/aws-names.ts'
import { TEST_ORIGIN } from '../../../testing/test-database.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { call, post } from '../../../testing/test-hub.ts'
import { until } from '../../../testing/test-until.ts'
import type { LakeCopyOn } from '../ingestion/test-lake-copy.ts'
import { DAILY, finished, lakeCopyOn, NOTAS, PARCEIROS } from '../ingestion/test-lake-copy.ts'
import { TreatTaskResult, TreatTaskSpec } from './treat-task.ts'

/** The inside a close test reaches past the public door (T5): the one close and the task's result. */
export type { TreatmentEnd } from './treatment-rows.ts'
export { closedIn } from './treatment-rows.ts'
export { TreatTaskResult }

const RunRow = z.object({
  id: TreatmentRunId,
  cause: z.string(),
  state: z.string(),
  failure: z.string().nullable(),
  select: z.array(z.string()),
  pending: z.array(z.object({ layer: z.string(), table: z.string() })),
  stopped_by: z.string().nullable(),
  task: z.string().nullable(),
  lake_id: z.string(),
  attempt: z.number(),
})

const VENDEDORES = { source: 'TGFVEN', name: 'sankhya__vendedores' }
export const OF_NOTAS = 'select nunota, codparc from silver.sankhya__notas'

type Options = Parameters<typeof lakeCopyOn>[1]

/** The treatment runs of a company with one connection: its copies' ends, the runs, their specs and tasks. */
function runsOf(on: LakeCopyOn, connection: string, base: string) {
  /** The connection's copy round ends complete with these tables, and the treatment's start ends. */
  async function copyEnded(names: readonly string[] = ['sankhya__notas', 'sankhya__parceiros']) {
    const [open] = await on.rows(
      `select id from copies.lake_run where connection_id = $1 and ended_at is null`,
      [connection],
    )
    if (open === undefined) assert.equal((await on.run(connection)).statusCode, 202)
    await finished(on, connection, names)
  }
  async function treatRuns() {
    const rows = await on.rows(
      `select id, cause, state, failure, "select", pending, stopped_by, task, lake_id, attempt
       from treatment.run order by started_at, id`,
    )
    return z.array(RunRow).parse(rows)
  }
  /** The run's specification, as the task reads it from the state bucket. */
  function specIn(run: string) {
    const key = `${stateBucketName(on.config.aws.account, on.config.aws.region)}/${treatSpecKey(on.companyId, run, 1)}`
    const text = on.aws.objects().get(key)
    assert.ok(text !== undefined, `the run has its spec at ${key}`)
    return TreatTaskSpec.parse(JSON.parse(text))
  }
  /** A POST with no body, as the screen sends Tratar agora and Parar. */
  function bare(url: string, who: Person = on.ana) {
    return on.hub.app.inject({
      method: 'POST',
      url,
      headers: { origin: TEST_ORIGIN, cookie: who.cookie },
    })
  }
  function treatNow(who?: Person) {
    return bare(`${base}/run`, who)
  }
  function stopRun(who?: Person) {
    return bare(`${base}/run/stop`, who)
  }
  function taskOf(run: string) {
    const task = on.aws.tasks().find(({ startedBy }) => startedBy === run)
    assert.ok(task !== undefined, 'the run has its task')
    return task
  }
  /** The run's task leaves its result in the state bucket and exits, as it does before ECS reports the stop. */
  function leaves(run: string, text: string, exitCode = 0) {
    const { account, region } = on.config.aws
    on.aws.putObject(`${stateBucketName(account, region)}/${runResultKey(on.companyId, run)}`, text)
    on.aws.endTask(taskOf(run).arn, 'EXITED', exitCode)
  }
  return { copyEnded, treatRuns, specIn, taskOf, leaves, bare, treatNow, stopRun }
}

/** What the Hub kept of the treatments, in counts. */
function savedOf(on: LakeCopyOn) {
  return on.rows(
    `select (select count(*)::int from treatment.model) as models,
            (select count(*)::int from treatment.version) as versions,
            (select count(*)::int from treatment.run) as runs`,
  )
}

export async function treatmentOn(t: TestContext, options: Options = {}) {
  const on = await lakeCopyOn(t, options)
  const connection = await on.linked()
  const marked = await on.put(connection, { tables: [NOTAS, PARCEIROS, VENDEDORES], ...DAILY })
  assert.equal(marked.statusCode, 200, marked.body)
  await on.hub.lakeRuns.idle()
  const base = `/api/companies/${on.companyId}/data/treated`
  const models = `${base}/models`
  function propose(
    sql: string,
    name = 'venda',
    who: Person = on.ana,
    description = 'Vendas',
    tests: readonly object[] = [],
  ) {
    return post(on.hub, who, models, { name, description, sql, tests })
  }
  async function proposed(sql: string, name = 'venda', tests: readonly object[] = []) {
    const response = await propose(sql, name, on.ana, 'Vendas', tests)
    assert.equal(response.statusCode, 201, response.body)
    return ProposedTreatment.parse(response.json())
  }
  /** A proposal made over the newest version, as a screen opened now would send it. */
  async function change(
    id: string,
    sql: string,
    who: Person = on.ana,
    description = 'Vendas',
    tests: readonly object[] = [],
  ) {
    const basedOn = (await read(id)).versions[0]?.number
    return post(on.hub, who, `${models}/${id}/versions`, { sql, description, tests, basedOn })
  }
  async function changed(
    id: string,
    sql: string,
    description?: string,
    tests: readonly object[] = [],
  ) {
    const response = await change(id, sql, on.ana, description, tests)
    assert.equal(response.statusCode, 201, response.body)
    return VersionView.parse(response.json())
  }
  function approve(id: string, number: number, hash: string, who: Person = on.ana) {
    return post(on.hub, who, `${models}/${id}/versions/${number}/approve`, { hash })
  }
  async function approved(id: string, version: { number: number; hash: string }, who?: Person) {
    const response = await approve(id, version.number, version.hash, who)
    assert.equal(response.statusCode, 200, response.body)
    return VersionView.parse(response.json())
  }
  async function listed(who: Person = on.ana) {
    const response = await call(on.hub, who, 'GET', base)
    assert.equal(response.statusCode, 200, response.body)
    return TreatedTables.parse(response.json())
  }
  async function read(id: string) {
    const response = await call(on.hub, on.ana, 'GET', `${models}/${id}`)
    assert.equal(response.statusCode, 200, response.body)
    return TreatmentModel.parse(response.json())
  }
  function markCopiedWithoutRun(...names: string[]) {
    return on.rows(`update copies.lake_table set rows = 3 where name = any($1)`, [names])
  }
  const runs = runsOf(on, connection, base)
  return {
    ...on,
    ...{ base, models, propose, proposed, change, changed, approve, approved, listed, read },
    saved: () => savedOf(on),
    ...{ connection, markCopiedWithoutRun, ...runs },
  }
}

export type TreatmentOn = Awaited<ReturnType<typeof treatmentOn>>

export function tableRuns(on: TreatmentOn, layer: string, table: string, who: Person = on.ana) {
  return call(
    on.hub,
    who,
    'GET',
    `/api/companies/${on.companyId}/lake-layers/${layer}/tables/${table}/runs`,
  )
}

/** The result a treatment task writes at its end, read by the contract before it is written. */
export function treatResult(
  run: string,
  models: object[],
  outcome: object = { kind: 'COMPLETE' },
  attempt = 1,
) {
  const sent = { type: 'TREAT_RESULT', version: 1, runId: run, attempt, outcome, models }
  return JSON.stringify(TreatTaskResult.parse(sent))
}

export function built(name: string, rows = 3, bytes?: number | null) {
  return { name, status: 'BUILT', rows, tests: [], ...(bytes === undefined ? {} : { bytes }) }
}

export function tableOf(view: TreatedTables, layer: 'silver' | 'gold', name: string) {
  const table = view.tables.find((each) => each.layer === layer && each.name === name)
  assert.ok(table !== undefined, `${layer}.${name}`)
  return table
}

type PlantedRun = Readonly<
  { lake: string; state: 'DONE' | 'STOPPED'; hours: number } & (
    | { rows: number; bytes?: number | null }
    | { rows: null; status?: 'HELD' | 'FAILED' | 'SKIPPED' }
  )
>

export async function plantRun(on: TreatmentOn, run: PlantedRun, name: string) {
  const id = randomUUID()
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at, stopped_by)
     values ($1, $2, $3, 'NOW', $4, '[]', 1, now() - make_interval(hours => $5), now() - make_interval(hours => $5), $6)`,
    [id, on.companyId, run.lake, run.state, run.hours, run.state === 'STOPPED' ? on.ana.id : null],
  )
  const status = run.rows === null ? (run.status ?? 'SKIPPED') : 'BUILT'
  const bytes = run.rows === null ? null : (run.bytes ?? null)
  await on.rows(
    `insert into treatment.model_run (run_id, company_id, name, status, rows, failure, bytes)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, on.companyId, name, status, run.rows, status === 'FAILED' ? 'Invalid query' : null, bytes],
  )
}

export function refusalOf(response: { statusCode: number; json(): unknown }) {
  const { code, table, position } = Object(response.json())
  return { status: response.statusCode, code, table, position }
}

/** The index of the test a refusal names, which `refusalOf` leaves out. */
export function testOf(response: { json(): unknown }) {
  return Object(response.json()).test
}

/** The place of the body a malformed request's refusal names. */
export function pathOf(response: { json(): unknown }) {
  return Object(response.json()).path
}

export function linesOf(on: TreatmentOn, message: string) {
  return on.hub.lines.filter((line) => line.message === message).map(({ fields }) => fields)
}

export async function consuming(t: TestContext, on: TreatmentOn) {
  t.after(() => on.hub.lakeRuns.queue.stop())
  await on.hub.lakeRuns.queue.start()
}

export async function closedRun(on: TreatmentOn, run: string) {
  await until(async () => {
    const [row] = await on.rows(`select ended_at from treatment.run where id = $1`, [run])
    return row?.ended_at !== null
  }, 'the run closed')
}
