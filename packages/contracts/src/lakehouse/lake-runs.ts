import { LAKE_TABLE_NAME_PATTERN } from '@conexus/app-contract'
import { z } from 'zod'
import { ChangedColumn } from './lake-columns.ts'
import { LakeRunMachine, LakeTableProgress, SystemMessage } from './lake-run-parts.ts'

export const LakeRunId = z.uuid().brand('LakeRunId')
export type LakeRunId = z.infer<typeof LakeRunId>
export const LakeTableName = z.string().regex(LAKE_TABLE_NAME_PATTERN).brand('LakeTableName')
export type LakeTableName = z.infer<typeof LakeTableName>

export const LAKE_RUN_FAILURE_CODES = [
  'COPY_SOURCE_NEEDS_REAUTH',
  'COPY_SOURCE_REFUSED',
  'COPY_SOURCE_UNREACHABLE',
  'COPY_SOURCE_UNREADABLE',
  'COPY_LAKE_UNAVAILABLE',
  'COPY_TASK_LOST',
  'COPY_LAKE_WRITE_FAILED',
  'COPY_PUBLISH_FAILED',
  'COPY_SOURCE_EMPTIED',
  'COPY_COLUMN_TYPE_CHANGED',
  'COPY_SOURCE_NOT_SERVED',
  'COPY_SOURCE_ADDRESS_REFUSED',
  'COPY_SOURCE_LOGIN_REFUSED',
  'COPY_SOURCE_TLS_REFUSED',
  'COPY_SOURCE_NOTHING_READABLE',
  'COPY_SOURCE_BRIDGE_REFUSED',
  'COPY_SOURCE_BRIDGE_OFFLINE',
  'COPY_SOURCE_CONNECTION_DROPPED',
] as const
export const LakeRunFailureCode = z.enum(LAKE_RUN_FAILURE_CODES)
export type LakeRunFailureCode = z.infer<typeof LakeRunFailureCode>

/** The failures that say the source refused the login: the connection's state hears each one. */
export const LAKE_REFUSED_LOGIN_CODES = [
  'COPY_SOURCE_NEEDS_REAUTH',
  'COPY_SOURCE_LOGIN_REFUSED',
] as const satisfies readonly LakeRunFailureCode[]

/** The failures that may pass by themselves: a round ended by one of them is tried again. */
export const LAKE_RETRIED_CODES = [
  'COPY_SOURCE_UNREACHABLE',
  'COPY_LAKE_UNAVAILABLE',
  'COPY_TASK_LOST',
  'COPY_LAKE_WRITE_FAILED',
  'COPY_SOURCE_BRIDGE_OFFLINE',
  'COPY_SOURCE_CONNECTION_DROPPED',
] as const satisfies readonly LakeRunFailureCode[]
export type LakeRetriedCode = (typeof LAKE_RETRIED_CODES)[number]

/** Founder, 2026-12-08: the round and two more tries. */
export const LAKE_ATTEMPTS = 3

const LakeRunBase = {
  id: LakeRunId,
  startedAt: z.iso.datetime(),
  /** On a table's runs: the table's own, from `lake_table_run` (T.39). */
  whole: z.boolean(),
  /** 1, or which try this is after the failed ones before it, up to `LAKE_ATTEMPTS`. */
  attempt: z.int().min(1),
}
const LakeRunCounts = {
  endedAt: z.iso.datetime(),
  read: z.int().min(0),
  written: z.int().min(0),
  /** Null: the round was not measured (the task died, or the endpoint was not there). */
  machine: LakeRunMachine.nullable(),
}
export const LakeRun = z.discriminatedUnion('outcome', [
  z.object({
    ...LakeRunBase,
    outcome: z.literal('RUNNING'),
    /** A person asked it to stop and it has not ended yet. */
    stopping: z.boolean(),
    /** The table's own; null on a connection's round, and when the Hub does not know. */
    progress: LakeTableProgress.nullable(),
  }),
  z.object({ ...LakeRunBase, ...LakeRunCounts, outcome: z.literal('COMPLETE') }),
  z.object({
    ...LakeRunBase,
    ...LakeRunCounts,
    outcome: z.literal('ERROR'),
    code: LakeRunFailureCode,
    /** Null when it stopped on no table, or on one the viewer does not read (`hiddenTable`). */
    failedTable: LakeTableName.nullable(),
    /** It stopped on a table the viewer does not read. */
    hiddenTable: z.boolean(),
    /** The system's answer, only for who reads the table; on no table, for who reads every table. */
    system: SystemMessage.nullable(),
    /** Under `COPY_COLUMN_TYPE_CHANGED`, the column, only for who reads the table; null otherwise. */
    changedColumn: ChangedColumn.nullable(),
    /** When the Hub starts the next try by itself, as this round's end set it; null: it set none. */
    retryAt: z.iso.datetime().nullable(),
  }),
  z.object({
    ...LakeRunBase,
    ...LakeRunCounts,
    outcome: z.literal('INTERRUPTED'),
    /** Who asked it to stop; null when no person did. */
    stoppedBy: z.object({ name: z.string() }).nullable(),
  }),
])
export type LakeRun = z.infer<typeof LakeRun>
