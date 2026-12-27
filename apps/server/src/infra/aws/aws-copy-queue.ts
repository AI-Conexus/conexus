import {
  DeleteTableCommand,
  paginateListTables,
  RenameTableCommand,
} from '@aws-sdk/client-s3tables'
import { DeleteMessageCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs'
import type { ConnectionId } from '@conexus/contracts'
import { z } from 'zod'
import type { AwsConfig } from '../config/aws.ts'
import type { LakeId } from './aws-names.ts'
import { bucketName } from './aws-names.ts'
import type { Attempt, AwsAnswer, Session, Where } from './aws-session.ts'
import { isNamed, POLL_SECONDS } from './aws-session.ts'
import { forgetStoppingPoint } from './aws-state.ts'

/** Any namespace AWS lists: a lake of an older recipe names its areas otherwise, and still deletes. */
type LakeTable = Readonly<{ namespace: string; name: string }>

export type CopyQueue = {
  /** One long poll, never the database. Aborting `signal` ends it with no answer. */
  receive(signal: AbortSignal): Promise<AwsAnswer<readonly { handle: string; body: string }[]>>
  acknowledge(handle: string): Promise<AwsAnswer<void>>
}
export type LakeTables = {
  list(at: Where, lake: LakeId): Promise<AwsAnswer<readonly LakeTable[]>>
  /** Renamed inside its namespace; `MISSING` when AWS has no such table, `TAKEN` when it has one by the new name. */
  rename(
    at: Where,
    lake: LakeId,
    table: LakeTable,
    to: string,
  ): Promise<AwsAnswer<'RENAMED' | 'MISSING' | 'TAKEN'>>
  /** A table AWS does not have counts as dropped. */
  drop(at: Where, lake: LakeId, table: LakeTable): Promise<AwsAnswer<void>>
  /** A table's stopping point, its stream (the table's name in the lake) in the connection's state file; one AWS does not have counts as forgotten. */
  forget(at: Where, connection: ConnectionId, stream: string): Promise<AwsAnswer<void>>
}

const Received = z.object({
  Messages: z.array(z.object({ ReceiptHandle: z.string(), Body: z.string() })).optional(),
})
const ListedTables = z.object({
  tables: z
    .array(
      z.object({
        namespace: z.tuple([z.string()]),
        name: z.string(),
      }),
    )
    .optional(),
})

function tableBucketArn(at: Where, lake: LakeId): string {
  return `arn:aws:s3tables:${at.region}:${at.account}:bucket/${bucketName(lake)}`
}

async function listTables({ clients, abortSignal }: Session, at: Where, lake: LakeId) {
  const tables: LakeTable[] = []
  for await (const page of paginateListTables(
    { client: clients.tables },
    { tableBucketARN: tableBucketArn(at, lake) },
    { abortSignal },
  ))
    for (const { namespace, name } of ListedTables.parse(page).tables ?? [])
      tables.push({ namespace: namespace[0], name })
  return tables
}

async function dropTable(
  { clients, abortSignal }: Session,
  at: Where,
  lake: LakeId,
  table: LakeTable,
) {
  try {
    await clients.tables.send(
      new DeleteTableCommand({
        tableBucketARN: tableBucketArn(at, lake),
        namespace: table.namespace,
        name: table.name,
      }),
      { abortSignal },
    )
  } catch (error) {
    if (!isNamed(error, 'NotFoundException')) throw error
  }
}

async function renameTable(
  { clients, abortSignal }: Session,
  at: Where,
  lake: LakeId,
  table: LakeTable,
  to: string,
) {
  try {
    await clients.tables.send(
      new RenameTableCommand({
        tableBucketARN: tableBucketArn(at, lake),
        namespace: table.namespace,
        name: table.name,
        newName: to,
      }),
      { abortSignal },
    )
  } catch (error) {
    if (isNamed(error, 'NotFoundException')) return 'MISSING'
    if (isNamed(error, 'ConflictException')) return 'TAKEN'
    throw error
  }
  return 'RENAMED'
}

/** The copy's end queue and the lake's tables over one `Attempt`, which owns the sessions (C56). */
export function copyQueuePorts(
  attempt: Attempt,
  copy: AwsConfig['copy'],
): { queue: CopyQueue; tables: LakeTables } {
  return {
    queue: {
      receive: (signal) =>
        attempt.queue('ReceiveMessage', signal, async ({ clients, abortSignal }) => {
          const read = Received.parse(
            await clients.poll.send(
              new ReceiveMessageCommand({
                QueueUrl: copy.queueUrl,
                MaxNumberOfMessages: 10,
                WaitTimeSeconds: POLL_SECONDS,
              }),
              { abortSignal },
            ),
          )
          return (read.Messages ?? []).map((message) => ({
            handle: message.ReceiptHandle,
            body: message.Body,
          }))
        }),
      acknowledge: (handle) =>
        attempt.queue('DeleteMessage', null, async ({ clients, abortSignal }) => {
          await clients.sqs.send(
            new DeleteMessageCommand({ QueueUrl: copy.queueUrl, ReceiptHandle: handle }),
            { abortSignal },
          )
        }),
    },
    tables: {
      list: (at, lake) =>
        attempt('ListTables', { ...at, lake }, (session) => listTables(session, at, lake)),
      rename: (at, lake, table, to) =>
        attempt('RenameTable', { ...at, lake }, (session) =>
          renameTable(session, at, lake, table, to),
        ),
      drop: (at, lake, table) =>
        attempt('DeleteTable', { ...at, lake }, (session) => dropTable(session, at, lake, table)),
      forget: (at, connection, stream) =>
        attempt('ForgetStoppingPoint', at, (session) =>
          forgetStoppingPoint(session, at, connection, stream),
        ),
    },
  }
}
