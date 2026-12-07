import type { ConnectionId, LakeInterval } from '@conexus/hub-api'
import { Cron } from 'croner'
import type { CopyAtStart, LakeRuns, ScheduledCopy } from '../../hub/copies/public.ts'
import { COPY_TIMEZONE, companyScope } from '../../hub/copies/public.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { logFailure } from '../../platform/failure.ts'

const RETRY_MS = 60_000

type Clocked = Exclude<LakeInterval, 'MANUAL'>

const STEPS = {
  '15m': { minutes: 15 },
  '30m': { minutes: 30 },
  '1h': { hours: 1 },
  '2h': { hours: 2 },
  '6h': { hours: 6 },
  '24h': { hours: 24 },
} as const satisfies Record<Clocked, { minutes: number } | { hours: number }>

const SAO_PAULO = new Intl.DateTimeFormat('en-GB', {
  timeZone: COPY_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function clockOf(anchor: Date): { hour: number; minute: number } {
  const parts = SAO_PAULO.formatToParts(anchor)
  function part(type: 'hour' | 'minute') {
    return Number(parts.find((each) => each.type === type)?.value ?? Number.NaN)
  }
  return { hour: part('hour'), minute: part('minute') }
}

/**
 * The cron of a connection's copy, counted from the minute and hour its copy was born in São Paulo
 * (T.38, Relógio): 10:07 at 15 minutes is `7,22,37,52 * * * *`, at 24 hours `7 10 * * *`; 11:07 at
 * 2 hours is `7 1-23/2 * * *`.
 */
export function cronOf(interval: Clocked, anchor: Date): string {
  const { hour, minute } = clockOf(anchor)
  const step = STEPS[interval]
  if ('minutes' in step) {
    const minutes = Array.from(
      { length: 60 / step.minutes },
      (_, at) => (minute % step.minutes) + at * step.minutes,
    )
    return `${minutes.join(',')} * * * *`
  }
  if (step.hours === 1) return `${minute} * * * *`
  if (step.hours === 24) return `${minute} ${hour} * * *`
  return `${minute} ${hour % step.hours}-23/${step.hours} * * *`
}

/**
 * The connections' clocks in the Hub's memory, one croner job per connection whose copy is not
 * MANUAL. They only say when: the schedule is `copies.lake_copy`'s, read again at each start, and
 * between fires they send the database nothing. One Hub process runs; two would start every round
 * twice, with only the open-round index between them.
 */
export function createLakeClock(deps: { start: LakeRuns['iniciarRodada']; log: FailureLog }) {
  const jobs = new Map<ConnectionId, Cron>()

  function remove(connection: ConnectionId): void {
    jobs.get(connection)?.stop()
    jobs.delete(connection)
  }

  function set({ companyId, connectionId, interval, anchor }: ScheduledCopy): Cron | undefined {
    remove(connectionId)
    if (interval === 'MANUAL') return undefined
    /** False once the connection's clock was changed or taken, or the Hub's clocks stopped. */
    function current() {
      return jobs.get(connectionId) === job
    }
    /** One try to open the round, answering whether the database kept it from being asked. */
    async function databaseOut(): Promise<boolean> {
      try {
        const answer = await deps.start(companyScope(companyId), connectionId, 'CLOCK')
        if (answer.kind === 'NO_COPY' && current()) remove(connectionId)
        return false
      } catch (error) {
        const failure = databaseFailure(error)
        logFailure(deps.log, failure, { companyId, connectionId })
        return failure.code === 'DATABASE_UNAVAILABLE'
      }
    }
    let firing = false
    // An hour that arrives while this still waits is dropped here, so an outage gives one late round.
    // croner's `protect` only holds such an hour back, and runs it once the job is free (10.0.1).
    async function fire(): Promise<void> {
      if (firing) return
      firing = true
      while (await databaseOut()) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS).unref())
        if (!current()) break
      }
      firing = false
    }
    // No `name`: croner keeps named jobs in one list of the process and refuses a repeated name.
    const options = { timezone: COPY_TIMEZONE, unref: true }
    const job: Cron = new Cron(cronOf(interval, anchor), options, fire)
    jobs.set(connectionId, job)
    return job
  }

  return Object.freeze({
    set(copy: ScheduledCopy): void {
      set(copy)
    },
    remove,
    /** The clock's next fire, or null when the connection has none. */
    next: (connection: ConnectionId): Date | null => jobs.get(connection)?.nextRun() ?? null,
    /**
     * At the Hub's start: a clock for each copy that is not MANUAL, and one round now for a copy
     * whose last round began before its last due time. A copy that never ran waits for its hour.
     */
    start(copies: readonly CopyAtStart[]): void {
      for (const { lastStartedAt, ...copy } of copies) {
        const job = set(copy)
        if (job === undefined || lastStartedAt === null) continue
        // croner leaves the reference's own second out of the past runs.
        const [due] = job.previousRuns(1, new Date(Date.now() + 1_000))
        if (due !== undefined && lastStartedAt < due) void job.trigger()
      }
    },
    stop(): void {
      for (const job of jobs.values()) job.stop()
      jobs.clear()
    },
  })
}

export type LakeClock = ReturnType<typeof createLakeClock>
