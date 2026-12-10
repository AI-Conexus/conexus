import type { AthenaClient } from '@aws-sdk/client-athena'
import { CloudFormationClient } from '@aws-sdk/client-cloudformation'
import { ECSClient } from '@aws-sdk/client-ecs'
import { LakeFormationClient } from '@aws-sdk/client-lakeformation'
import { S3Client } from '@aws-sdk/client-s3'
import { S3TablesClient } from '@aws-sdk/client-s3tables'
import { SQSClient } from '@aws-sdk/client-sqs'
import { SSMClient } from '@aws-sdk/client-ssm'
import { fromIni, fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import type { CompanyId } from '@conexus/hub-api'
import { z } from 'zod'
import { CappedHandler, READ_REPLY_CAP_BYTES } from './aws-capped.ts'
import type { LakeId } from './aws-names.ts'
import { granterRoleArn, TAG_COMPANY, TAG_LAKE } from './aws-names.ts'
import type { HubCredentials, Reader, ReaderTags } from './aws-reader.ts'
import { readersOf } from './aws-reader.ts'
import type { AwsAccount, AwsConfig, AwsRegion } from './config-aws.ts'
import type { FailureLog } from './failure.ts'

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
/** Where a Lake Formation call runs: always in one lake, whose granter the company's session enters. */
export type LakeWhere = Where & Readonly<{ lake: LakeId }>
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
  | 'ReceiveMessage'
  | 'DeleteMessage'
  | 'ListTables'
  | 'DeleteTable'
  | 'ForgetStoppingPoint'
  | 'PutObject'
  | 'GetObject'
  | 'ListPermissions'
  | 'BatchGrantPermissions'
  | 'BatchRevokePermissions'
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
// A batch of 20 grants took 4.7 s in the proof (#1647 U1: 50 grants, 3 calls, 14.1 s), and no screen
// waits on one: the reconcile runs behind the answer. So a Lake Formation call has its own deadline.
export const GRANT_DEADLINES = { requestMs: 15_000, callMs: 20_000 }
export type GrantDeadlines = typeof GRANT_DEADLINES
// A read of the lake took 2 to 4.5 s from Brazil, results included (#1647 M4). A table's first rows
// have 10 s from the start to the answer and a person's query 5 s (card #1647, F8); a request within
// either has 5 s.
export type ReadVerb = 'TABLE' | 'QUERY'
export const READ_DEADLINES = {
  requestMs: 5_000,
  callMs: { TABLE: 10_000, QUERY: 5_000 } satisfies Record<ReadVerb, number>,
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
  ssm: SSMClient
  sqs: SQSClient
  /** The queue's long poll, whose request outlasts the others' deadline. */
  poll: SQSClient
}
export type Session = Readonly<{ clients: Clients; abortSignal: AbortSignal }>
/** The lake's granter, entered from the company's session of that lake (card #1647, option (b)). */
export type GrantSession = Readonly<{ grants: LakeFormationClient; abortSignal: AbortSignal }>

type Deadlines = Readonly<{
  calls: AwsDeadlines
  grants: GrantDeadlines
  reads: ReadDeadlines
}>

function handlerOf(connectionMs: number, requestMs: number, cap?: number) {
  const options = {
    connectionTimeout: connectionMs,
    requestTimeout: requestMs,
    throwOnRequestTimeout: true,
  }
  return new CappedHandler(options, cap)
}

function sessionsOf(
  aws: AwsConfig,
  { calls: deadlines, grants: grantDeadlines, reads }: Deadlines,
  log: FailureLog,
  readersKept?: number,
) {
  const requestHandler = handlerOf(deadlines.connectionMs, deadlines.requestMs)
  const pollHandler = handlerOf(deadlines.connectionMs, POLL_SECONDS * 1_000 + POLL_GRACE_MS)
  const endpoint = aws.endpoint === undefined ? {} : { endpoint: aws.endpoint }
  const pathStyle = aws.endpoint === undefined ? {} : { forcePathStyle: true }
  // The base key's file, as the config owner checked it, and only its default profile (S31).
  const base = fromIni({
    filepath: aws.credentialsFile,
    configFilepath: aws.credentialsFile,
    profile: 'default',
  })
  const hubSessions = new Map<string, ReturnType<typeof fromTemporaryCredentials>>()
  function hubCredentials(company: string, lake: LakeId | undefined, region: AwsRegion) {
    const key = `${company} ${lake ?? ''} ${region}`
    const known = hubSessions.get(key)
    if (known !== undefined) return known
    const tags = [{ Key: TAG_COMPANY, Value: company }]
    if (lake !== undefined) tags.push({ Key: TAG_LAKE, Value: lake })
    const credentials = fromTemporaryCredentials({
      params: {
        RoleArn: aws.hubRoleArn,
        RoleSessionName: `hub-${company}`,
        Tags: tags,
        DurationSeconds: SESSION_SECONDS,
      },
      masterCredentials: base,
      clientConfig: { region, requestHandler, ...endpoint },
    })
    hubSessions.set(key, credentials)
    return credentials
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
      sqs: new SQSClient({ ...shared, credentials }),
      poll: new SQSClient({ ...shared, requestHandler: pollHandler, credentials }),
    }
    sessions.set(key, clients)
    return clients
  }
  const grantHandler = handlerOf(deadlines.connectionMs, grantDeadlines.requestMs)
  const granterAt = grantersOf({ hubCredentials, endpoint, requestHandler, grantHandler })
  const readHandler = handlerOf(deadlines.connectionMs, reads.requestMs, READ_REPLY_CAP_BYTES)
  const readerAt = readersOf({
    ...{ hubCredentials, endpoint, requestHandler: readHandler, log },
    ...(readersKept === undefined ? {} : { kept: readersKept }),
  })
  return { clientsAt, granterAt, readerAt }
}

/**
 * The granter trusts only the Hub's role in a session that carries this company and this lake, and
 * asks for the company's tag alone (`infra/aws/lib/granter.ts`): so the chain starts from that session.
 */
function grantersOf(of: {
  hubCredentials: HubCredentials
  endpoint: { endpoint?: string }
  requestHandler: CappedHandler
  grantHandler: CappedHandler
}): (at: LakeWhere) => LakeFormationClient {
  const granters = new Map<string, LakeFormationClient>()
  return function granterAt(at) {
    const key = `${at.company} ${at.lake} ${at.region} ${at.account}`
    const known = granters.get(key)
    if (known !== undefined) return known
    const credentials = fromTemporaryCredentials({
      params: {
        RoleArn: granterRoleArn(at.account, at.lake),
        RoleSessionName: `hub-${at.company}`,
        Tags: [{ Key: TAG_COMPANY, Value: at.company }],
        DurationSeconds: SESSION_SECONDS,
      },
      masterCredentials: of.hubCredentials(at.company, at.lake, at.region),
      clientConfig: { region: at.region, requestHandler: of.requestHandler, ...of.endpoint },
    })
    const grants = new LakeFormationClient({
      ...{ region: at.region, requestHandler: of.grantHandler, ...of.endpoint },
      credentials,
    })
    granters.set(key, grants)
    return grants
  }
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
  /** Lake Formation's calls: the lake's granter, under the grants' own deadline. */
  grants<T>(
    call: AwsCall,
    at: LakeWhere,
    work: (session: GrantSession) => Promise<T>,
  ): Promise<AwsAnswer<T>>
  /**
   * A read of the lake as the asker: the reader role entered with the asker's tags, and a deadline
   * for the whole read that the caller's signal may end sooner. Its work answers for itself.
   */
  reads<T>(
    at: LakeWhere,
    tags: ReaderTags,
    verb: ReadVerb,
    work: (session: ReadSession) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<ReadAnswer<T>>
}

/** The asker's Athena client and the read's deadline. */
type ReadSession = Readonly<{ athena: AthenaClient; abortSignal: AbortSignal }>
/** What a read's work answered, or why there was no reader to run it. */
type ReadAnswer<T> = Readonly<{ kind: 'DONE'; value: T }> | Exclude<Reader, { kind: 'READER' }>

export function attemptsOf(deps: {
  aws: AwsConfig
  log: FailureLog
  deadlines: AwsDeadlines
  grantDeadlines: GrantDeadlines
  readDeadlines: ReadDeadlines
  readersKept?: number
}): Attempt {
  const { clientsAt, granterAt, readerAt } = sessionsOf(
    deps.aws,
    { calls: deps.deadlines, grants: deps.grantDeadlines, reads: deps.readDeadlines },
    deps.log,
    deps.readersKept,
  )
  async function attempt<T>(call: AwsCall, at: Where, work: (session: Session) => Promise<T>) {
    try {
      const abortSignal = AbortSignal.timeout(deps.deadlines.callMs)
      const clients = clientsAt(at.company, at.lake, at.region)
      return { kind: 'DONE', value: await work({ clients, abortSignal }) } as const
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
      return { kind: 'DONE', value: await work({ clients, abortSignal }) }
    } catch (error) {
      if (signal?.aborted === true) return { kind: 'NO_ANSWER' }
      return mapped(deps.log, call, error)
    }
  }
  async function grants<T>(
    call: AwsCall,
    at: LakeWhere,
    work: (session: GrantSession) => Promise<T>,
  ): Promise<AwsAnswer<T>> {
    try {
      const abortSignal = AbortSignal.timeout(deps.grantDeadlines.callMs)
      return { kind: 'DONE', value: await work({ grants: granterAt(at), abortSignal }) }
    } catch (error) {
      return mapped(deps.log, call, error)
    }
  }
  async function reads<T>(
    at: LakeWhere,
    tags: ReaderTags,
    verb: ReadVerb,
    work: (session: ReadSession) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<ReadAnswer<T>> {
    const reader = await readerAt(at, tags)
    if (reader.kind !== 'READER') return reader
    const deadline = AbortSignal.timeout(deps.readDeadlines.callMs[verb])
    const abortSignal = signal === undefined ? deadline : AbortSignal.any([deadline, signal])
    return { kind: 'DONE', value: await work({ athena: reader.athena, abortSignal }) }
  }
  return Object.assign(attempt, { queue, grants, reads })
}
