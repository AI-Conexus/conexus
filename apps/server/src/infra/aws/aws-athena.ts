import { setTimeout as sleep } from 'node:timers/promises'
import type { AthenaClient, GetQueryExecutionCommandOutput } from '@aws-sdk/client-athena'
import {
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
} from '@aws-sdk/client-athena'
import type { LakeColumn, PersonId } from '@conexus/contracts'
import type { FailureLog } from '../failure.ts'
import type { LakeId } from './aws-names.ts'
import { athenaCatalogName, workgroupName } from './aws-names.ts'
import type { ReaderAccess, ReaderWhere, readersOf } from './aws-reader.ts'
import type { AwsCall, ReadDeadlines, ReadScreen, ReadVerb } from './aws-session.ts'
import { mapped, THROTTLING } from './aws-session.ts'

/** The most rows one read brings; one more is fetched to know there are more (criterion 20). */
const ROWS_MAX = 200

/**
 * What a read of the lake answers. `NOT_FOUND` is Athena saying it shows the asker no such table,
 * which it says of a missing one and of one outside the reader's session; it carries no message. A
 * table outside the asker's access returns no row and no column, though its refusal may read as
 * another (founder, 2026-12-10). No reply of Athena's reaches the caller but a refusal's scrubbed
 * text.
 */
export type LakeQueryAnswer =
  | Readonly<{
      kind: 'ROWS'
      columns: readonly LakeColumn[]
      rows: readonly (readonly (string | null)[])[]
      more: boolean
    }>
  | Readonly<{ kind: 'NOT_FOUND' }>
  | Readonly<{ kind: 'QUERY_REFUSED'; message: string }>
  | Readonly<{ kind: 'BUSY' | 'DEADLINE' | 'UNREACHABLE' }>

type LakeQuery = Readonly<{
  lake: LakeId
  /** The database an unqualified name reads: the table's layer for `TABLE`, `bronze` for `QUERY`. */
  database: string
  sql: string
  /** The read's deadline, and the caller's cancellation. */
  signal: AbortSignal
  log: FailureLog
}>

/**
 * How Athena says it shows no such table (recorded, #1647): a missing table, a missing catalog, and
 * Lake Formation's refusal to describe a name, whether it comes at the start or as the failure of
 * the query. A `FAILED` is named by its error type and the first words of its reason, since one type
 * serves several errors.
 */
const NOT_FOUND_FAILURES = [
  { type: 1301, says: /^TABLE_NOT_FOUND:/ },
  { type: 1006, says: /^CATALOG_NOT_FOUND:/ },
]
const LAKE_FORMATION_REFUSES = /Insufficient Lake Formation permission\(s\)/

const TOO_LARGE = 'The result is too large to return: select fewer columns or fewer rows.'
const FIRST_STEP_MS = 100
const LAST_STEP_MS = 500

function waitOf(look: number): number {
  return Math.min(FIRST_STEP_MS * (look + 1), LAST_STEP_MS)
}

/** An error's name, which is all of it that a log line keeps. */
function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown'
}

/**
 * Athena's reason for a refusal, without the account, the lake, its catalog or any role, which name
 * the installation and never help the asker (S40): the catalog's identifier chain keeps its area,
 * and any other account, ARN or catalog is dropped.
 */
function scrubbed(message: string, lake: LakeId): string {
  return message
    .replace(
      /(?:"?awsdatacatalog\$iceberg-aws"?\.)?"?catalog:\d{12}:s3tablescatalog\/[\w-]+\$schema:(\w+)"?\./g,
      '$1.',
    )
    .replace(/arn:aws[\w-]*:[^\s'",;)]+/g, '<arn>')
    .replace(/catalog:\d{12}:s3tablescatalog\/[\w-]+/g, 'catalog')
    .replace(/s3tablescatalog\/[\w-]+/g, 'catalog')
    .replaceAll(workgroupName(lake), 'lake')
    .replace(/(?<!\d)\d{12}(?!\d)/g, '<account>')
    .trim()
}

function refusal(reason: string, lake: LakeId): LakeQueryAnswer {
  if (LAKE_FORMATION_REFUSES.test(reason)) return { kind: 'NOT_FOUND' }
  return { kind: 'QUERY_REFUSED', message: scrubbed(reason, lake) }
}

/** The answer for an error the call raised, or `undefined` when it is not one this read maps. */
function answerOfError(a: LakeQuery, call: AwsCall, error: unknown): LakeQueryAnswer | undefined {
  if (a.signal.aborted) return { kind: 'DEADLINE' }
  if (error instanceof RangeError) return { kind: 'QUERY_REFUSED', message: TOO_LARGE }
  if (call === 'StartQueryExecution' && nameOf(error) === 'InvalidRequestException') {
    const reason = error instanceof Error ? error.message : ''
    return refusal(reason, a.lake)
  }
  if (THROTTLING.has(nameOf(error))) {
    a.log.error({ call, code: nameOf(error) }, 'AWS_CALL_FAILED')
    return { kind: 'BUSY' }
  }
  return undefined
}

async function stop(client: AthenaClient, a: LakeQuery, id: string): Promise<void> {
  try {
    await client.send(new StopQueryExecutionCommand({ QueryExecutionId: id }), {
      abortSignal: AbortSignal.timeout(STOP_MS),
    })
  } catch (error) {
    a.log.error({ code: nameOf(error) }, 'LAKE_READ_STOP_FAILED')
  }
}
// A stop outlives the read's own deadline, which has run out by the time it is needed.
const STOP_MS = 3_000

type Finished = Pick<GetQueryExecutionCommandOutput, 'QueryExecution'>

/** The query's state, looked at until it ends; a read past its deadline throws the signal's reason. */
async function finished(client: AthenaClient, a: LakeQuery, id: string): Promise<Finished> {
  for (let look = 0; ; look += 1) {
    const read = await client.send(new GetQueryExecutionCommand({ QueryExecutionId: id }), {
      abortSignal: a.signal,
    })
    const state = read.QueryExecution?.Status?.State
    if (state === 'SUCCEEDED' || state === 'FAILED' || state === 'CANCELLED') return read
    await sleep(waitOf(look), undefined, { signal: a.signal })
  }
}

function failureOf(read: Finished, a: LakeQuery): LakeQueryAnswer {
  const status = read.QueryExecution?.Status
  const reason = status?.StateChangeReason ?? status?.AthenaError?.ErrorMessage ?? ''
  const type = status?.AthenaError?.ErrorType
  if (NOT_FOUND_FAILURES.some((one) => one.type === type && one.says.test(reason)))
    return { kind: 'NOT_FOUND' }
  return refusal(reason, a.lake)
}

async function rowsOf(client: AthenaClient, a: LakeQuery, id: string, read: Finished) {
  const results = await client.send(
    // A query's first row is its header, which a statement of the engine's own (SHOW, DESCRIBE) lacks.
    new GetQueryResultsCommand({ QueryExecutionId: id, MaxResults: ROWS_MAX + 2 }),
    { abortSignal: a.signal },
  )
  const set = results.ResultSet
  const columns = (set?.ResultSetMetadata?.ColumnInfo ?? []).map(
    (column): LakeColumn => ({ name: column.Name ?? '', type: column.Type ?? '' }),
  )
  const all = (set?.Rows ?? []).map((row) =>
    (row.Data ?? []).map((cell) => cell.VarCharValue ?? null),
  )
  const header = read.QueryExecution?.StatementType === 'DML' ? 1 : 0
  const rows = all.slice(header)
  return {
    kind: 'ROWS',
    columns,
    rows: rows.slice(0, ROWS_MAX),
    more: rows.length > ROWS_MAX,
  } as const
}

/**
 * Starts the query in the lake's workgroup and catalog, looks at it until it ends, and brings the
 * first 200 rows. At the deadline, or when the caller gives up, the query is stopped (the
 * workgroup's 1 GiB cutoff bounds one whose stop fails). What the asker may read is their reader
 * session's to say.
 */
async function queryLake(client: AthenaClient, a: LakeQuery): Promise<LakeQueryAnswer> {
  let id: string | undefined
  let call: AwsCall = 'StartQueryExecution'
  try {
    const started = await client.send(
      new StartQueryExecutionCommand({
        QueryString: a.sql,
        WorkGroup: workgroupName(a.lake),
        QueryExecutionContext: { Catalog: athenaCatalogName(a.lake), Database: a.database },
      }),
      { abortSignal: a.signal },
    )
    id = started.QueryExecutionId
    if (id === undefined) throw new TypeError('no query id in the reply')
    call = 'GetQueryExecution'
    const read = await finished(client, a, id)
    const state = read.QueryExecution?.Status?.State
    if (state === 'FAILED') return failureOf(read, a)
    if (state !== 'SUCCEEDED') return { kind: 'UNREACHABLE' }
    call = 'GetQueryResults'
    return await rowsOf(client, a, id, read)
  } catch (error) {
    const known = answerOfError(a, call, error)
    // Once the query has ended there is nothing left to stop.
    if (id !== undefined && call !== 'GetQueryResults') await stop(client, a, id)
    if (known !== undefined) return known
    mapped(a.log, call, error)
    return { kind: 'UNREACHABLE' }
  }
}

/** One read: the screen that waits and the verb, which give its deadline; the database an unqualified name reads, and the SQL. */
type LakeSql = Readonly<{
  screen: ReadScreen
  verb: ReadVerb
  database: string
  sql: string
  signal?: AbortSignal
}>

/** The lake's reads (card #1647), each in the reader session the asker's access gives. */
export type LakeReads = Readonly<{
  read(
    at: ReaderWhere,
    personId: PersonId,
    access: ReaderAccess,
    read: LakeSql,
  ): Promise<LakeQueryAnswer>
}>

export function lakeReadsOf(deps: {
  readerOf: ReturnType<typeof readersOf>
  deadlines: ReadDeadlines
  log: FailureLog
}): LakeReads {
  return {
    read(at, personId, access, { screen, verb, database, sql, signal }) {
      const deadline = AbortSignal.timeout(deps.deadlines.callMs[screen][verb])
      return queryLake(deps.readerOf(at, personId, access), {
        ...{ lake: at.lake, database, sql, log: deps.log },
        signal: signal === undefined ? deadline : AbortSignal.any([deadline, signal]),
      })
    },
  }
}
