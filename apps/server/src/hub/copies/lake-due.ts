import { DAY_ZONE } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { lakeCopy } from './tables.ts'

export const COPY_TIMEZONE = DAY_ZONE

/** The database's clock, which every time of a copy is read against. */
export const NOW = sql`statement_timestamp()`

/**
 * The copy's first due time after now, by the database's clock: whole intervals from the minute the
 * copy was born in São Paulo, so 10:07 at 15 minutes is :07, :22, :37 and :52; null under MANUAL.
 */
export const NEXT_DUE = sql`case when ${lakeCopy.interval} <> 'MANUAL' then (
  date_bin(${lakeCopy.interval}::interval, ${NOW} at time zone ${COPY_TIMEZONE},
    date_trunc('minute', ${lakeCopy.createdAt} at time zone ${COPY_TIMEZONE}))
  + ${lakeCopy.interval}::interval) at time zone ${COPY_TIMEZONE} end`

/**
 * The first Sunday after now at 03 and the minute the copy was born, in São Paulo, so companies do
 * not all start together; null under OFF or MANUAL. 2026-01-04 was a Sunday.
 */
export const NEXT_FULL = sql`case when ${lakeCopy.fullRead} = 'WEEKLY' and ${lakeCopy.interval} <> 'MANUAL' then (
  date_bin('7 days', ${NOW} at time zone ${COPY_TIMEZONE},
    timestamp '2026-01-04 03:00' + make_interval(mins =>
      extract(minute from ${lakeCopy.createdAt} at time zone ${COPY_TIMEZONE})::int))
  + interval '7 days') at time zone ${COPY_TIMEZONE} end`
