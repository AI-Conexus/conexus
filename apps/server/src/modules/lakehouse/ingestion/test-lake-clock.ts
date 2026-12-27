import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { ConnectionId, LakeRunId } from '@conexus/contracts'
import { LakeRunId as LakeRunIdSchema } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { Database } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { silent } from '../../../testing/test-database.ts'
import { createLakeClock } from './lake-clock.ts'
import { NEXT_FULL } from './lake-due.ts'
import { lakeCopy } from './schema.ts'
import type { LakeRunOn } from './test-lake-run.ts'
import { lakeRunOn, queued, runsWith } from './test-lake-run.ts'

type Deps = Parameters<typeof createLakeClock>[0]

/** A copies' clock of its own, as another Hub on the same database; stopped at the test's end. */
export function clockOn(t: TestContext, on: LakeRunOn, change: Partial<Deps> = {}) {
  const clock = createLakeClock({
    database: on.hub.test.database,
    companies: on.companies,
    start: on.runs.iniciarRodada,
    source: on.hub.connectors.copies,
    log: silent,
    ...change,
  })
  t.after(() => clock.stop())
  return clock
}

/**
 * A clock's database that counts the statements' transactions it was asked for and refuses them
 * while `out` says so, as a database that does not answer.
 */
export function watchedDatabase(on: LakeRunOn) {
  const real = on.hub.test.database
  const seen = { asked: 0, out: (_kind: 'read' | 'command') => false }
  function reach(kind: 'read' | 'command') {
    seen.asked += 1
    if (seen.out(kind)) throw new Failure('DATABASE_UNAVAILABLE')
  }
  const database: Database = {
    ...real,
    async read(scope, work) {
      reach('read')
      return real.read(scope, work)
    },
    async command(scope, work) {
      reach('command')
      return real.command(scope, work)
    },
  }
  return { database, seen }
}

const BORN_AT_NOON = `
  create function copies.born_at_noon() returns trigger language plpgsql as
    'begin
       new.created_at := (timestamp ''2026-01-05 12:00''
         + make_interval(mins => extract(minute from new.created_at)::int))
         at time zone ''America/Sao_Paulo'';
       return new;
     end';
  create trigger born_at_noon before insert on copies.lake_copy
    for each row execute function copies.born_at_noon()`

/**
 * Every copy created from here on is born at 12 and its minute, in São Paulo. A step of 24h or 2h
 * then never lands on the whole read's Sunday at 03, whatever the moment of the run.
 */
export async function bornAtNoon(on: Pick<LakeRunOn, 'rows'>) {
  await on.rows(BORN_AT_NOON)
}

/** Moves the copy's next time to this far from the database's now; a negative one is late. */
export async function dueIn(on: LakeRunOn, connection: string, interval: string) {
  await on.rows(
    `update copies.lake_copy set next_due_at = statement_timestamp() + $1::interval where connection_id = $2`,
    [interval, connection],
  )
}

const DUE = `
  select next_due_at is null as none,
         coalesce(next_due_at > now() and next_due_at <= now() + $2::interval, false) as within,
         coalesce(extract(epoch from next_due_at - date_trunc('minute', created_at))::bigint
           % extract(epoch from $2::interval)::bigint = 0, false) as on_step
    from copies.lake_copy where connection_id = $1`

/** The copy's next time against `step`: none, within one step from now, and on the step from its birth minute. */
export async function dueOf(on: LakeRunOn, connection: string, step: string) {
  const [row] = await on.rows(DUE, [connection, step])
  return row
}

export const NEXT_STEP = { none: false, within: true, on_step: true }
export const NO_TIME = { none: true, within: false, on_step: false }

/** Moves the copy's whole read to this far from the database's now. */
export async function fullDueIn(on: Pick<LakeRunOn, 'rows'>, connection: string, interval: string) {
  await on.rows(
    `update copies.lake_copy set full_due_at = statement_timestamp() + $1::interval where connection_id = $2`,
    [interval, connection],
  )
}

/** The time passes until the copy's next regular time: both of its times come this much closer. */
export async function arrive(on: Pick<LakeRunOn, 'rows'>, connection: string) {
  await on.rows(
    `update copies.lake_copy
        set next_due_at = next_due_at - (next_due_at - now() + interval '1 second'),
            full_due_at = full_due_at - (next_due_at - now() + interval '1 second')
      where connection_id = $1`,
    [connection],
  )
}

const FULL = `
  select full_due_at is null as none,
         coalesce(to_char(full_due_at at time zone 'America/Sao_Paulo', 'ID HH24:MI:SS')
           = '7 03:' || to_char(created_at at time zone 'America/Sao_Paulo', 'MI') || ':00', false) as sunday,
         coalesce(full_due_at > now() and full_due_at <= now() + interval '7 days', false) as within,
         coalesce(full_due_at = next_due_at, false) as with_regular
    from copies.lake_copy where connection_id = $1`

/** The copy's whole read: none, on a Sunday at 03 and its birth minute, ahead, or with the regular time. */
export async function fullOf(on: Pick<LakeRunOn, 'rows'>, connection: string) {
  const [row] = await on.rows(FULL, [connection])
  return row
}

export const NEXT_SUNDAY = { none: false, sunday: true, within: true, with_regular: false }
export const NO_FULL = { none: true, sunday: false, within: false, with_regular: false }
/** A try pending: the whole read waits for the next regular time. */
export const AT_REGULAR = { none: false, sunday: false, within: true, with_regular: true }

export async function retryArrives(on: Pick<LakeRunOn, 'rows'>, connection: string) {
  await on.rows(
    `update copies.lake_copy set retry_due_at = statement_timestamp() - interval '1 second'
      where connection_id = $1`,
    [connection],
  )
}

/** The round the clock opens when the pending try is due. */
export async function tried(
  t: TestContext,
  on: LakeRunOn,
  connection: ConnectionId,
  start = on.runs.iniciarRodada,
) {
  await retryArrives(on, connection)
  const opened: LakeRunId[] = []
  const clock = clockOn(t, on, {
    start: async (...asked) => {
      const answer = await start(...asked)
      opened.push(queued(answer))
      return answer
    },
  })
  await clock.start()
  await clock.wake()
  await on.runs.idle()
  await clock.stop()
  assert.equal(opened.length, 1)
  return LakeRunIdSchema.parse(opened[0])
}

/** A whole round the clock opened and that failed before it cleared the saved places. */
export async function failedBeforeClearing(
  t: TestContext,
  tables: Parameters<LakeRunOn['copied']>[0],
) {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied(tables)
  let down = true
  const runs = runsWith(t, on, {
    source: {
      ...on.hub.connectors.copies,
      open: async (at) =>
        down
          ? { kind: 'FAILED', code: 'COPY_SOURCE_UNREACHABLE', system: null }
          : on.hub.connectors.copies.open(at),
    },
  })
  await fullDueIn(on, connection, '-1 minute')
  const clock = clockOn(t, on, { start: runs.iniciarRodada })
  await clock.start()
  await clock.wake()
  await runs.idle()
  await clock.stop()
  assert.deepEqual(await fullOf(on, connection), AT_REGULAR, 'the login failed')

  async function triedAgain() {
    down = false
    const retry = await tried(t, on, connection, runs.iniciarRodada)
    await runs.idle()
    const [row] = await on.rows(`select whole, attempt from copies.lake_run where id = $1`, [retry])
    return row
  }
  return { on, connection, triedAgain }
}

/**
 * Leaves an owed whole read where the clock parks it when the next regular time is also the next
 * Sunday's slot.
 */
export async function waitsAtNextSunday(on: LakeRunOn, connection: string) {
  await on.hub.test.database.command(on.at, (tx) =>
    tx.update(lakeCopy).set({ fullDueAt: NEXT_FULL }).where(eq(lakeCopy.connectionId, connection)),
  )
}
