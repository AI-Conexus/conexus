import { CloudFormationClient } from '@aws-sdk/client-cloudformation'
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs'
import { ECSClient } from '@aws-sdk/client-ecs'
import { S3Client } from '@aws-sdk/client-s3'
import { S3TablesClient } from '@aws-sdk/client-s3tables'
import { SQSClient } from '@aws-sdk/client-sqs'
import { SSMClient } from '@aws-sdk/client-ssm'
import { fromIni, fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import type { CompanyId } from '@conexus/contracts'
import { z } from 'zod'
import type { AwsAccount, AwsConfig, AwsRegion } from '../config/aws.ts'
import type { FailureLog } from '../failure.ts'
import { inSpan } from '../tracing/trace.ts'
import { CappedHandler, READ_REPLY_CAP_BYTES } from './aws-capped.ts'
import type { LakeId } from './aws-names.ts'
import { TAG_COMPANY, TAG_LAKE } from './aws-names.ts'
import type { HubCredentials } from './aws-reader.ts'
import { readersOf } from './aws-reader.ts'

/** What AWS said: a refusal names its error for the log; silence may have taken effect. */
export type AwsAnswer<T> =
  | { kind: 'DONE'; value: T }
  | { kind: 'REFUSED'; code: string }
  | { kind: 'NO_ANSWER' }
/**
 * Where a call runs: the company's session, and for a call the Hub role fences to one lake (passing
 * its task roles, listing and deleting its tables) that lake, which the session then carries.
 */
export type Where = Readonly<{
  company: CompanyId
  account: AwsAccount
  region: AwsRegion
  lake?: LakeId
}>
export type AwsCall =
  | 'CreateStack'
  | 'DescribeStacks'
  | 'DescribeStackEvents'
  | 'DeleteStack'
  | 'Leftover'
  | 'PutParameter'
  | 'DeleteParameter'
  | 'RunTask'
  | 'StopTask'
  | 'DescribeTasks'
  | 'ListTasks'
  | 'GetLogEvents'
  | 'ReceiveMessage'
  | 'DeleteMessage'
  | 'ListTables'
  | 'DeleteTable'
  | 'RenameTable'
  | 'ForgetStoppingPoint'
  | 'PutObject'
  | 'GetObject'
  | 'StartQueryExecution'
  | 'GetQueryExecution'
  | 'GetQueryResults'
  | 'StopQueryExecution'

// The screen gives up on the Hub at 10 s (web platform/hub.ts), and a read of a moving lake makes
// up to three calls in a row: the stack, then its first failure and the leftover, or the deletion
// and the stack again. So a call has 3 s, its retries included, and a silent AWS leaves the read
// answering the row as it is (criterion 49). One request answers in under a second (the study's
// P5); the 25 s of a creation are CloudFormation's, after CreateStack answers.
export const DEADLINES = { connectionMs: 1_000, requestMs: 2_000, callMs: 3_000 }
export type AwsDeadlines = typeof DEADLINES
// A read of the lake took 2 to 4.5 s from Brazil, results included (#1647 M4). A table's first rows
// have 10 s from the start to the answer. A query has 5 s with no screen waiting, as an agent asks
// it (card #1647, F8), and 30 s when a person waits at the Explorer (card #1703, row 9); a request
// within either has 5 s.
export type ReadVerb = 'TABLE' | 'QUERY'
export type ReadScreen = 'EXPLORER' | 'NONE'
export const READ_DEADLINES = {
  requestMs: 5_000,
  callMs: {
    NONE: { TABLE: 10_000, QUERY: 5_000 },
    EXPLORER: { TABLE: 10_000, QUERY: 30_000 },
  } satisfies Record<ReadScreen, Record<ReadVerb, number>>,
}
export type ReadDeadlines = typeof READ_DEADLINES
/** The queue's one long poll waits this long at AWS; its request may take a little more. */
export const POLL_SECONDS = 20
const POLL_GRACE_MS = 5_000
/** The shortest session AssumeRole grants; the Hub role allows an hour. */
const SESSION_SECONDS = 900
export const THROTTLING = new Set([
  'Throttling',
  'ThrottlingException',
  'TooManyRequestsException',
  'RequestLimitExceeded',
])
/** The stand-in company tag the Hub role's trust policy requires of the queue's session. */
const QUEUE_SESSION_COMPANY = 'copy-queue'

const ServiceError = z.object({
  name: z.string(),
  $metadata: z.object({ httpStatusCode: z.number(), attempts: z.number().optional() }),
})

/**
 * A 4xx that is not a rate limit is AWS's refusal, with no effect. Anything else is silence, whose
 * effect is unknown: a rate limit or a 5xx the SDK's own retries did not clear, a deadline, a cut
 * connection, a reply past the cap. The log takes the call, the error's name and the attempts:
 * never AWS's sentence, which names the account and the role (C51, S41).
 */
export function mapped(log: FailureLog, call: AwsCall, error: unknown): AwsAnswer<never> {
  const answered = ServiceError.safeParse(error)
  const code = answered.success
    ? answered.data.name
    : error instanceof Error
      ? error.name
      : 'unknown'
  const status = answered.success ? answered.data.$metadata.httpStatusCode : 0
  const attempts = answered.success ? (answered.data.$metadata.attempts ?? 1) : 0
  const refused = status >= 400 && status < 500 && !THROTTLING.has(code)
  log.error({ call, code, status, attempts }, 'AWS_CALL_FAILED')
  return refused ? { kind: 'REFUSED', code } : { kind: 'NO_ANSWER' }
}

/** AWS saying the thing is not there, by the error's name: what a deletion wanted. */
export function isNamed(error: unknown, ...names: readonly string[]): boolean {
  return error instanceof Error && names.includes(error.name)
}

type Clients = {
  stacks: CloudFormationClient
  tables: S3TablesClient
  /** The copies' stopping points, in the bucket the task's Meltano writes them to. */
  state: S3Client
  ecs: ECSClient
  logs: CloudWatchLogsClient
  ssm: SSMClient
  sqs: SQSClient
  /** The queue's long poll, whose request outlasts the others' deadline. */
  poll: SQSClient
}
export type Session = Readonly<{ clients: Clients; abortSignal: AbortSignal }>

function sessionsOf(aws: AwsConfig, deadlines: AwsDeadlines, reads: ReadDeadlines) {
  function handlerOf(requestMs: number, cap?: number) {
    const options = {
      connectionTimeout: deadlines.connectionMs,
      requestTimeout: requestMs,
      throwOnRequestTimeout: true,
    }
    return new CappedHandler(options, cap)
  }
  const requestHandler = handlerOf(deadlines.requestMs)
  const pollHandler = handlerOf(POLL_SECONDS * 1_000 + POLL_GRACE_MS)
  const endpoint = aws.endpoint === undefined ? {} : { endpoint: aws.endpoint }
  const pathStyle = aws.endpoint === undefined ? {} : { forcePathStyle: true }
  // The base key's file, as the config owner checked it, and only its default profile (S31).
  const base = fromIni({
    filepath: aws.credentialsFile,
    configFilepath: aws.credentialsFile,
    profile: 'default',
  })
  function hubCredentials(
    company: string,
    lake: LakeId | undefined,
    region: AwsRegion,
  ): ReturnType<HubCredentials> {
    const tags = [{ Key: TAG_COMPANY, Value: company }]
    if (lake !== undefined) tags.push({ Key: TAG_LAKE, Value: lake })
    return fromTemporaryCredentials({
      params: {
        RoleArn: aws.hubRoleArn,
        RoleSessionName: `hub-${company}`,
        Tags: tags,
        DurationSeconds: SESSION_SECONDS,
      },
      masterCredentials: base,
      clientConfig: { region, requestHandler, ...endpoint },
    })
  }
  const sessions = new Map<string, Clients>()
  function clientsAt(company: string, lake: LakeId | undefined, region: AwsRegion): Clients {
    const key = `${company} ${lake ?? ''} ${region}`
    const known = sessions.get(key)
    if (known !== undefined) return known
    const shared = { region, requestHandler, ...endpoint }
    const credentials = hubCredentials(company, lake, region)
    const clients = {
      stacks: new CloudFormationClient({ ...shared, credentials }),
      tables: new S3TablesClient({ ...shared, credentials }),
      state: new S3Client({ ...shared, ...pathStyle, credentials }),
      ecs: new ECSClient({ ...shared, credentials }),
      ssm: new SSMClient({ ...shared, credentials }),
      logs: new CloudWatchLogsClient({ ...shared, credentials }),
      sqs: new SQSClient({ ...shared, credentials }),
      poll: new SQSClient({ ...shared, requestHandler: pollHandler, credentials }),
    }
    sessions.set(key, clients)
    return clients
  }
  const readerOf = readersOf({
    hubCredentials,
    client: { ...endpoint, requestHandler: handlerOf(reads.requestMs, READ_REPLY_CAP_BYTES) },
  })
  return { clientsAt, readerOf }
}

/** The one door of every call: a session of the company, a deadline for the whole call, and AWS's answer mapped. */
export type Attempt = {
  <T>(call: AwsCall, at: Where, work: (session: Session) => Promise<T>): Promise<AwsAnswer<T>>
  /** The queue's calls: the Hub's own session, and the caller's signal in place of the deadline. */
  queue<T>(
    call: AwsCall,
    signal: AbortSignal | null,
    work: (session: Session) => Promise<T>,
  ): Promise<AwsAnswer<T>>
  /** The lake's reader as one asker enters it, from the company's session of that lake. */
  readerOf: ReturnType<typeof readersOf>
}

export function attemptsOf(deps: {
  aws: AwsConfig
  log: FailureLog
  deadlines: AwsDeadlines
  readDeadlines: ReadDeadlines
}): Attempt {
  const { clientsAt, readerOf } = sessionsOf(deps.aws, deps.deadlines, deps.readDeadlines)
  /** AWS's SDK is not seen by the fetch instrumentation, so each of its calls gets its span here. */
  function spanned<T>(call: AwsCall, work: () => Promise<T>) {
    return inSpan(`aws ${call}`, { 'conexus.aws.operation': call }, work)
  }
  async function attempt<T>(call: AwsCall, at: Where, work: (session: Session) => Promise<T>) {
    try {
      const abortSignal = AbortSignal.timeout(deps.deadlines.callMs)
      const clients = clientsAt(at.company, at.lake, at.region)
      const value = await spanned(call, () => work({ clients, abortSignal }))
      return { kind: 'DONE', value } as const
    } catch (error) {
      return mapped(deps.log, call, error)
    }
  }
  async function queue<T>(
    call: AwsCall,
    signal: AbortSignal | null,
    work: (session: Session) => Promise<T>,
  ): Promise<AwsAnswer<T>> {
    const abortSignal = signal ?? AbortSignal.timeout(deps.deadlines.callMs)
    try {
      const clients = clientsAt(QUEUE_SESSION_COMPANY, undefined, deps.aws.region)
      return { kind: 'DONE', value: await spanned(call, () => work({ clients, abortSignal })) }
    } catch (error) {
      if (signal?.aborted === true) return { kind: 'NO_ANSWER' }
      return mapped(deps.log, call, error)
    }
  }
  return Object.assign(attempt, { queue, readerOf })
}
