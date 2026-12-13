import { writeFileSync } from 'node:fs'
import {
  ChangedColumn,
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeRunFailureCode,
  LakeRunId,
  LakeRunMachine,
  LakeTableName,
  LakeTableProgress,
  LakeTableTotals,
  SourceTableId,
  SystemMessage,
} from '@conexus/hub-api'
import { z } from 'zod'
import { AwsRegion } from '../../platform/config-aws.ts'
import { taskOutcome } from '../../platform/task-outcome.ts'
import { AccountRef } from '../connectors/public.ts'

/** One lake table into one app's published data (N3): which, where, and the rows its window keeps. */
export const PublishTable = z.object({
  lake: LakeTableName,
  /** The app's `dados_<projectId>`, and the alias its version reads the table by. */
  schema: z.string().max(63),
  table: z.string().max(63),
  /** Where a change of the columns is loaded before the swap: the alias with `__cx`, which no alias has. */
  shadow: z.string().max(63),
  /** The columns both of the app's versions read; the task adds the lake table's key. */
  columns: z.array(z.string().min(1).max(63)).min(1),
  /** The window's first day, worked out once from the round's start; null publishes the whole table. */
  since: z.object({ column: z.string().min(1).max(63), from: z.iso.date() }).nullable(),
})
export type PublishTable = z.infer<typeof PublishTable>

/** The object beside the round's result in the state bucket: what the task publishes, with no secret. */
export const PublishPlan = z.object({ tables: z.array(PublishTable).min(1) })
export type PublishPlan = z.infer<typeof PublishPlan>

export const CopyTaskSpec = z.object({
  version: z.literal(1),
  runId: LakeRunId,
  attempt: z.int().min(1),
  /** The round's place among the copy's rounds: its row's `started_at` in ms, the Hub database's clock. */
  order: z.int().min(0),
  companyId: CompanyId,
  connector: ConnectorId,
  connectionId: ConnectionId,
  account: AccountRef.nullable(),
  startDate: z.iso.date().nullable(),
  credential: z.record(z.string(), z.string()),
  /**
   * `whole`: the Hub asks the table read from the start. `mayEmpty`: a person said the table is
   * empty, so a pass with no row removes its rows; the Hub asks that table `whole` too. Sent only
   * when true, since the parameter holds 8 KB and an older image refuses a field it does not know.
   */
  tables: z
    .array(
      z.object({
        source: SourceTableId,
        name: LakeTableName,
        whole: z.boolean(),
        mayEmpty: z.literal(true).optional(),
      }),
    )
    .min(1),
  lake: z.object({ bucketArn: z.string(), region: AwsRegion }),
  /** Where the task writes its result before it exits: the Hub reads it when ECS reports the stop. */
  resultObject: z.url(),
  /**
   * The apps' published data after the lake's update: the publisher's address, a secret as
   * `credential` is, and the plan's object. Null: no app of a ready database reads a table of the round.
   */
  publish: z.object({ database: z.url(), plan: z.url() }).nullable(),
})
export type CopyTaskSpec = z.infer<typeof CopyTaskSpec>

/** When a table's copy began and ended, by the task's clock; absent from an image that does not say. */
const TableTimes = {
  startedAt: z.iso.datetime().nullable().optional(),
  endedAt: z.iso.datetime().nullable().optional(),
}

/** The one object the task writes at the end of its round; never a row's content. */
export const CopyTaskResult = z.object({
  type: z.literal('RESULT'),
  version: z.literal(1),
  runId: LakeRunId,
  attempt: z.int().min(1),
  outcome: z.discriminatedUnion('kind', [
    ...taskOutcome({
      code: LakeRunFailureCode,
      table: LakeTableName.nullable(),
      system: SystemMessage.nullable(),
      /** The column whose type changed, under `COPY_COLUMN_TYPE_CHANGED`; absent from an older image. */
      column: ChangedColumn.nullable().optional(),
    }).options,
    z.object({ kind: z.literal('INTERRUPTED') }),
  ]),
  tables: z.array(
    z.object({
      name: LakeTableName,
      read: z.int().min(0),
      written: z.int().min(0),
      /** The cells written rounded half up at the ninth place, in a column without a declared scale (0083). */
      rounded: z.int().min(0),
      rows: z.int().min(0).nullable(),
      /** The applied table's size in the lake; null when the round applied it and could not read it; absent when the round did not apply it, or from an older image. */
      bytes: z.int().min(0).nullable().optional(),
      whole: z.boolean(),
      /** The lake took this table's pass whole in this round; false for a table held back by a failure, absent from an older image. */
      applied: z.boolean().optional(),
      /** Absent from an image that does not count. */
      totals: LakeTableTotals.nullable().optional(),
      ...TableTimes,
    }),
  ),
  machine: LakeRunMachine.nullable().optional(),
})
export type CopyTaskResult = z.infer<typeof CopyTaskResult>

/**
 * The object the task rewrites beside its result while the round runs. Only screens read it: nothing
 * that closes a round does.
 */
export const CopyTaskProgress = z.object({
  tables: z.array(LakeTableProgress.extend({ name: LakeTableName, ...TableTimes })),
})
export type CopyTaskProgress = z.infer<typeof CopyTaskProgress>

export const COPY_TASK_SCHEMA = new URL(
  '../../../../extraction/contract/copy-task.schema.json',
  import.meta.url,
)

export function copyTaskSchema() {
  return {
    spec: z.toJSONSchema(CopyTaskSpec),
    result: z.toJSONSchema(CopyTaskResult),
    publish: z.toJSONSchema(PublishPlan),
    progress: z.toJSONSchema(CopyTaskProgress),
  }
}

if (import.meta.main)
  writeFileSync(COPY_TASK_SCHEMA, `${JSON.stringify(copyTaskSchema(), null, 2)}\n`)
