import { writeFileSync } from 'node:fs'
import {
  ChangedColumn,
  CompanyId,
  ConnectionId,
  ConnectorId,
  LAKE_COLUMN_TYPES,
  LakeRunFailureCode,
  LakeRunId,
  LakeRunMachine,
  LakeTableName,
  LakeTableProgress,
  LakeTableTotals,
  SourceTableId,
  SystemMessage,
} from '@conexus/contracts'
import { z } from 'zod'
import { taskOutcome } from '../../../infra/aws/task-outcome.ts'
import { AwsRegion } from '../../../infra/config/aws.ts'
import { AccountRef, DATABASE_DIALECTS } from '../../connectors/index.ts'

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

/** The port a connection through the internet reaches: the copy's network leaves by no other. */
const DIRECT_PORT = '5432'

/** How the task reaches a database, which is the connection's and not the source's (decision 0092). */
const DirectReach = z.object({ kind: z.literal('DIRECT') })
/** `ponte-<id of the connection>.conexus.fun`: the bridge the Hub made for that one connection. */
const BridgeReach = z.object({
  kind: z.literal('CLOUDFLARE'),
  hostname: z.string().regex(/^ponte-[0-9a-f-]{36}\.conexus\.fun$/),
})

/** `KIT`: the kit's HTTP calls through `tap-conexus`; `DATABASE`: the database tap. */
const KitSource = z.object({ kind: z.literal('KIT') })
function databaseSource<Reach extends z.ZodType>(reach: Reach) {
  return z.object({ kind: z.literal('DATABASE'), dialect: z.enum(DATABASE_DIALECTS), reach })
}

/** A database source's `credential`: where the reach leaves from, and the machine token of a bridge. */
const login = {
  host: z.string(),
  database: z.string().min(1),
  user: z.string().min(1),
  password: z.string(),
}
/** A TCP port, 1 to 65535: a pattern, so that the generated schema carries the bound. */
const PORT = /^([1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])$/

/**
 * The spec is a union, not a refinement: the generated JSON Schema is the task's only copy of these
 * rules, which a `superRefine` would leave to a hand-written mirror in the task.
 * Which source a round reads decides its credential: a bridge brings its machine token and any port;
 * the internet brings none and leaves by 5432; the kit's is free.
 */
const sources = [
  { source: KitSource.optional(), credential: z.record(z.string(), z.string()) },
  {
    source: databaseSource(DirectReach),
    credential: z.strictObject({ ...login, port: z.literal(DIRECT_PORT) }),
  },
  {
    source: databaseSource(BridgeReach),
    credential: z.strictObject({
      ...login,
      port: z.string().regex(PORT),
      bridge_client_id: z.string(),
      bridge_client_secret: z.string(),
    }),
  },
]

const CopyTable = z.object({
  source: SourceTableId,
  name: LakeTableName,
  whole: z.boolean(),
  mayEmpty: z.literal(true).optional(),
  /** A table of an account: the place the tap asks, so it does not list the whole account. */
  place: z.string().min(1).optional(),
})

/** A round with no table must discover, and one that discovers has no table to read. */
const rounds = [
  { tables: z.array(CopyTable).min(1), discover: z.literal(true).optional() },
  { tables: z.array(CopyTable).max(0), discover: z.literal(true) },
]

const spec = {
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
  lake: z.object({ bucketArn: z.string(), region: AwsRegion }),
  /** Where the task writes its result before it exits: the Hub reads it when ECS reports the stop. */
  resultObject: z.url(),
  /**
   * The apps' published data after the lake's update: the publisher's address, a secret as
   * `credential` is, and the plan's object. Null: no app of a ready database reads a table of the round.
   */
  publish: z.object({ database: z.url(), plan: z.url() }).nullable(),
}

/**
 * `tables`: `whole`: the Hub asks the table read from the start. `mayEmpty`: a person said the table is
 * empty, so a pass with no row removes its rows; the Hub asks that table `whole` too. Sent only
 * when true, since the parameter holds 8 KB and an older image refuses a field it does not know;
 * `place` is sent only for a table of an account, and only when the whole spec still fits.
 * `source` absent: `KIT`, so a round of the kit reads as before and an older image reads the spec.
 * `discover`: a round that only lists the database's tables, with `tables` empty.
 */
export const CopyTaskSpec = z.union(
  rounds.flatMap((round) => sources.map((source) => z.object({ ...spec, ...round, ...source }))),
)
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
  /** Only a round that discovers, and ended `COMPLETE`: the tables the login reads and their keys. */
  discovered: z
    .array(
      z.object({
        schema: z.string(),
        table: z.string(),
        /** Null when the name does not fit `SourceTableId`: the table is listed and not marked. */
        source: SourceTableId.nullable(),
        key: z.array(z.string()),
      }),
    )
    .optional(),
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
      /** Only a database's table: its columns as the lake holds them; the kit's come from the dictionary. */
      columns: z.array(z.object({ name: z.string(), type: z.enum(LAKE_COLUMN_TYPES) })).optional(),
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

/** The Parameter Store's advanced tier, which `Intelligent-Tiering` picks past the standard 4 KB. */
export const PARAMETER_MAX_BYTES = 8 * 1_024

/** The spec as its parameter holds it. Places that do not fit leave: the task then lists the whole account. */
export function specText(spec: CopyTaskSpec): string {
  const placed = JSON.stringify(spec)
  if (Buffer.byteLength(placed) <= PARAMETER_MAX_BYTES) return placed
  return JSON.stringify({
    ...spec,
    tables: spec.tables.map(({ place: _place, ...table }) => table),
  })
}

export const COPY_TASK_SCHEMA = new URL(
  '../../../../../extraction/contract/copy-task.schema.json',
  import.meta.url,
)

export function copyTaskSchema() {
  return {
    spec: z.toJSONSchema(CopyTaskSpec, { reused: 'ref' }),
    result: z.toJSONSchema(CopyTaskResult),
    publish: z.toJSONSchema(PublishPlan),
    progress: z.toJSONSchema(CopyTaskProgress),
  }
}

if (import.meta.main)
  writeFileSync(COPY_TASK_SCHEMA, `${JSON.stringify(copyTaskSchema(), null, 2)}\n`)
