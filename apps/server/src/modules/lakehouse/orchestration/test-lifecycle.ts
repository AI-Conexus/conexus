import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { LakeRunId } from '@conexus/contracts'
import type { CopyTasks } from '../../../infra/aws/aws.ts'
import { post } from '../../../testing/test-hub.ts'
import { DAILY, lakeCopyOn, NOTAS, runsOf } from '../ingestion/test-lake-copy.ts'
import { leave, result } from '../ingestion/test-lake-queue.ts'
import { built, treatmentOn, treatResult } from '../transformation/test-treatment.ts'

/** The ends both kinds of round share, whatever each calls them in its own row. */
export type LifecycleEnd = 'OPEN' | 'COMPLETE' | 'LOST' | 'INTERRUPTED' | 'START_FAILED'

type Tasks = (real: CopyTasks) => CopyTasks

type Base = Awaited<ReturnType<typeof lakeCopyOn>>

/** The database out for one write: Postgres refuses it as it does while shutting down (57P01). */
async function refuseWrites(on: Base, table: string, column: string) {
  await on.rows(`create function public.database_out() returns trigger language plpgsql
    as $$ begin raise exception using errcode = '57P01'; end $$`)
  await on.rows(`create trigger database_out before update of ${column} on ${table}
    for each row execute function public.database_out()`)
}

function shared(t: TestContext, on: Base) {
  t.after(() => on.hub.lakeRuns.queue.stop())
  async function idle() {
    await on.hub.lakeRuns.idle()
    await on.hub.treatment.idle()
  }
  return {
    aws: on.aws,
    idle,
    /** The Hub's consumer of ECS's stops, started once: it reads while a round is open. */
    async consume() {
      if (!on.hub.lakeRuns.queue.reading()) await on.hub.lakeRuns.queue.start()
    },
    /**
     * The consumer stops for good, as in a Hub that was down when the task stopped: the sweep is
     * then the one reader of what the task left.
     */
    stopConsuming: () => on.hub.lakeRuns.queue.stop(),
    taskOf(run: string): string {
      const task = on.aws.tasks().find(({ startedBy }) => startedBy === run)
      assert.ok(task !== undefined, 'the round has its task')
      return task.arn
    },
    lines: (message: string) =>
      on.hub.lines.filter((line) => line.message === message).map(({ fields }) => fields),
  }
}

async function copyLifecycle(t: TestContext, tasks?: Tasks) {
  const on = await lakeCopyOn(t, tasks === undefined ? {} : { tasks })
  const base = shared(t, on)
  const connection = await on.linked()
  let first = true

  /** The connection's next round, answered before its start ends: its first by saving the copy. */
  async function opening(): Promise<string> {
    const saves = first
    first = false
    const answer = saves
      ? await on.put(connection, { tables: [NOTAS], ...DAILY })
      : await on.run(connection)
    assert.ok(answer.statusCode === 200 || answer.statusCode === 202, answer.body)
    const [run] = (await runsOf(on, connection)).slice(-1)
    return String(run?.id)
  }

  async function rowOf(run: string) {
    const [row] = await on.rows(
      `select outcome, code, ended_at from copies.lake_run where id = $1`,
      [run],
    )
    return row
  }

  return {
    ...base,
    opening,
    async open() {
      const run = await opening()
      await base.idle()
      return run
    },
    leave: (run: string) => leave(on, run, result(LakeRunId.parse(run))),
    rowOf,
    async endOf(run: string): Promise<LifecycleEnd> {
      const row = await rowOf(run)
      if (row?.ended_at === null) return 'OPEN'
      if (row?.outcome === 'COMPLETE' || row?.outcome === 'INTERRUPTED') return row.outcome
      assert.ok(
        row?.code === 'COPY_TASK_LOST' || row?.code === 'COPY_LAKE_UNAVAILABLE',
        String(row?.code),
      )
      return row.code === 'COPY_TASK_LOST' ? 'LOST' : 'START_FAILED'
    },
    refuseKeep: () => refuseWrites(on, 'copies.lake_run', 'task_arn'),
    async keptTask(run: string): Promise<unknown> {
      const [row] = await on.rows(`select task_arn from copies.lake_run where id = $1`, [run])
      return row?.task_arn
    },
    async keepTask(run: string, arn: string | null) {
      await on.rows(`update copies.lake_run set task_arn = $1 where id = $2`, [arn, run])
    },
    async age(run: string) {
      await on.rows(
        `update copies.lake_run set started_at = now() - interval '3 days' where id = $1`,
        [run],
      )
    },
    async stop() {
      const url = `${on.base}/${connection}/lake-copy/run/stop`
      const answer = await post(on.hub, on.ana, url, {})
      assert.equal(answer.statusCode, 202, answer.body)
    },
    /** The copy sweeps its connection's open round when the next one is asked, open or not. */
    async sweep() {
      await on.run(connection)
      await base.idle()
    },
    events: {
      ended: 'COPY_RUN_ENDED',
      swept: 'COPY_RUN_SWEPT',
      undone: 'COPY_START_UNDONE',
      unrecorded: 'COPY_TASK_UNRECORDED',
    },
  }
}

async function treatmentLifecycle(t: TestContext, tasks?: Tasks) {
  const on = await treatmentOn(t, tasks === undefined ? {} : { tasks })
  const base = shared(t, on)
  // The copy the world saved ends here, so that the only open rounds are the treatment's.
  await on.copyEnded([])
  await on.markCopiedWithoutRun('sankhya__notas', 'sankhya__parceiros', 'sankhya__vendedores')

  async function opening(): Promise<string> {
    const answer = await on.treatNow()
    assert.equal(answer.statusCode, 202, answer.body)
    const [row] = await on.rows(`select id from treatment.run order by started_at desc limit 1`)
    return String(row?.id)
  }

  async function rowOf(run: string) {
    const [row] = await on.rows(
      `select state, failure, ended_at from treatment.run where id = $1`,
      [run],
    )
    return row
  }

  return {
    ...base,
    opening,
    async open() {
      const run = await opening()
      await base.idle()
      return run
    },
    leave(run: string) {
      const { account, region } = on.config.aws
      const models = ['silver__sankhya__notas'].map((name) => built(name))
      on.aws.putObject(
        `conexus-estado-${account}-${region}/${on.companyId}/runs/${run}.json`,
        treatResult(run, models),
      )
    },
    rowOf,
    async endOf(run: string): Promise<LifecycleEnd> {
      const row = await rowOf(run)
      if (row?.ended_at === null) return 'OPEN'
      if (row?.state === 'DONE') return 'COMPLETE'
      if (row?.state === 'STOPPED') return 'INTERRUPTED'
      assert.ok(
        row?.failure === 'TREAT_TASK_STOPPED' || row?.failure === 'TREAT_START_FAILED',
        String(row?.failure),
      )
      return row.failure === 'TREAT_TASK_STOPPED' ? 'LOST' : 'START_FAILED'
    },
    refuseKeep: () => refuseWrites(on, 'treatment.run', 'task'),
    async keptTask(run: string): Promise<unknown> {
      const [row] = await on.rows(`select task from treatment.run where id = $1`, [run])
      return row?.task
    },
    async keepTask(run: string, arn: string | null) {
      await on.rows(`update treatment.run set task = $1 where id = $2`, [arn, run])
    },
    async age(run: string) {
      await on.rows(
        `update treatment.run set started_at = now() - interval '3 days' where id = $1`,
        [run],
      )
    },
    async stop() {
      const answer = await on.stopRun()
      assert.equal(answer.statusCode, 202, answer.body)
    },
    sweep: () => on.hub.treatment.sweepAll(),
    events: {
      ended: 'TREATMENT_RUN_CLOSED',
      swept: 'TREATMENT_RUN_SWEPT',
      undone: 'TREAT_START_UNDONE',
      unrecorded: 'TREAT_TASK_UNRECORDED',
    },
  }
}

/** Each kind of round the Hub runs outside itself: one suite proves the lifecycle of both. */
export const KINDS = { COPY: copyLifecycle, TREATMENT: treatmentLifecycle }

export type LifecycleOn = Awaited<ReturnType<typeof copyLifecycle>>
