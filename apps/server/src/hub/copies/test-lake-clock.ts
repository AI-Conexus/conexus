import type { TestContext } from 'node:test'
import type { Database } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { silent } from '../../platform/test-database.ts'
import { createLakeClock } from './lake-clock.ts'
import type { LakeRunOn } from './test-lake-run.ts'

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
