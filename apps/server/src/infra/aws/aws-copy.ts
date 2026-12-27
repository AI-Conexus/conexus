import { GetLogEventsCommand } from '@aws-sdk/client-cloudwatch-logs'
import type { RunTaskCommandInput } from '@aws-sdk/client-ecs'
import {
  DescribeTasksCommand,
  ListTasksCommand,
  RunTaskCommand,
  StopTaskCommand,
} from '@aws-sdk/client-ecs'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import type { PutParameterCommandInput } from '@aws-sdk/client-ssm'
import { DeleteParameterCommand, PutParameterCommand } from '@aws-sdk/client-ssm'
import type { LakeRunId, TreatmentRunId } from '@conexus/contracts'
import { z } from 'zod'
import type { AwsConfig } from '../config/aws.ts'
import {
  COPY_CONTAINER,
  COPY_LOG_GROUP,
  RUN_PARAMETER_PREFIX,
  RUN_PARAMETER_VARIABLE,
  runProgressKey,
  runResultKey,
  stateBucketName,
  TREAT_OBJECT_VARIABLE,
} from './aws-names.ts'
import type { Attempt, AwsAnswer, Session, Where } from './aws-session.ts'
import { isNamed } from './aws-session.ts'

export const TaskArn = z.string().startsWith('arn:aws:ecs:').brand('TaskArn')
export type TaskArn = z.infer<typeof TaskArn>
export const RunParameter = z.string().startsWith(RUN_PARAMETER_PREFIX).brand('RunParameter')
export type RunParameter = z.infer<typeof RunParameter>

/** A round's machine, as Fargate's task sizes count it: `cpu` in units of 1/1024 vCPU, `memory` in MiB. */
type Machine = Readonly<{ cpu: number; memory: number }>

/** A task as ECS describes it: stopped with the exit of its container, or unknown to it. */
type TaskState =
  | Readonly<{ kind: 'RUNNING' }>
  | Readonly<{ kind: 'STOPPED'; exitCode: number | null }>
  | Readonly<{ kind: 'MISSING' }>

export type TaskLogLine = Readonly<{ at: number; message: string }>

export type CopyTasks = {
  putRun(at: Where, run: { name: RunParameter; spec: string }): Promise<AwsAnswer<void>>
  /** A parameter AWS does not have counts as deleted. */
  deleteRun(at: Where, name: RunParameter): Promise<AwsAnswer<void>>
  start(
    at: Where,
    run: {
      token: string
      startedBy: LakeRunId
      writer: string
      parameter: RunParameter
      machine: Machine
    },
  ): Promise<AwsAnswer<TaskArn>>
  /** A treatment round's task: the copy's, with the treatment role and the specification's object. */
  treat(
    at: Where,
    run: {
      token: string
      startedBy: TreatmentRunId
      role: string
      object: { key: string }
      machine: Machine
    },
  ): Promise<AwsAnswer<TaskArn>>
  /** A JSON object in the region's state bucket under `key`: a treatment's specification, a round's publish plan. */
  putObject(at: Where, object: { key: string; body: string }): Promise<AwsAnswer<void>>
  /** What a round's task left in the state bucket: its result as JSON, or null when it left none or not JSON. */
  result(at: Where, run: string): Promise<AwsAnswer<unknown>>
  /** The text of a running round's progress object, or null when its task has written none. */
  progress(at: Where, run: string): Promise<AwsAnswer<string | null>>
  /** A task AWS does not have, or has stopped, counts as stopped. */
  stop(at: Where, task: TaskArn): Promise<AwsAnswer<void>>
  state(at: Where, task: TaskArn): Promise<AwsAnswer<TaskState>>
  /** The lines a task wrote to CloudWatch, oldest first; a task with no stream is `REFUSED`. */
  log(at: Where, task: TaskArn): Promise<AwsAnswer<readonly TaskLogLine[]>>
  /** The task a round started, found by its `startedBy` when the Hub fell before it kept the ARN (running first, then stopped). */
  find(at: Where, startedBy: LakeRunId | TreatmentRunId): Promise<AwsAnswer<TaskArn | null>>
}

const Started = z.object({
  tasks: z.array(z.object({ taskArn: TaskArn })).optional(),
  failures: z.array(z.object({ reason: z.string().optional() })).optional(),
})
const Described = z.object({
  tasks: z
    .array(
      z.object({
        lastStatus: z.string(),
        containers: z
          .array(z.object({ name: z.string(), exitCode: z.int().optional() }))
          .optional(),
      }),
    )
    .optional(),
})
/** What the task wrote: a JSON object, which `CopyTaskResult` or `TreatTaskResult` then reads. */
const Written = z.record(z.string(), z.unknown())
const Listed = z.object({ taskArns: z.array(TaskArn).optional() })

type TaskRun = Readonly<{ token: string; startedBy: string; role: string; machine: Machine }>

function taskInput(
  copy: AwsConfig['copy'],
  run: TaskRun,
  variable: { name: string; value: string },
) {
  return {
    cluster: copy.clusterArn,
    taskDefinition: copy.taskFamily,
    launchType: 'FARGATE',
    count: 1,
    clientToken: run.token,
    startedBy: run.startedBy,
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: [...copy.subnets],
        securityGroups: [copy.securityGroup],
        assignPublicIp: 'ENABLED',
      },
    },
    overrides: {
      cpu: String(run.machine.cpu),
      memory: String(run.machine.memory),
      taskRoleArn: run.role,
      containerOverrides: [{ name: COPY_CONTAINER, environment: [variable] }],
    },
  } as const satisfies RunTaskCommandInput
}

/** The `RunTask` request of a round, shared with `scripts/record-aws.ts` so that what is recorded is what is sent. */
export function runTaskInput(copy: AwsConfig['copy'], run: Parameters<CopyTasks['start']>[1]) {
  const variable = { name: RUN_PARAMETER_VARIABLE, value: run.parameter }
  return taskInput(copy, { ...run, role: run.writer }, variable)
}

/** The `RunTask` request of a treatment round: the copy's, with the object's address in place of the parameter. */
function treatTaskInput(
  copy: AwsConfig['copy'],
  at: Where,
  run: Parameters<CopyTasks['treat']>[1],
) {
  const value = `s3://${stateBucketName(at.account, at.region)}/${run.object.key}`
  return taskInput(copy, run, { name: TREAT_OBJECT_VARIABLE, value })
}

async function runTask({ clients, abortSignal }: Session, input: ReturnType<typeof taskInput>) {
  const read = Started.parse(await clients.ecs.send(new RunTaskCommand(input), { abortSignal }))
  const task = read.tasks?.[0]
  if (task !== undefined) return { kind: 'STARTED', task: task.taskArn } as const
  return { kind: 'NOT_STARTED', reason: read.failures?.[0]?.reason ?? 'NO_TASK' } as const
}

async function taskState(
  { clients, abortSignal }: Session,
  copy: AwsConfig['copy'],
  task: TaskArn,
): Promise<TaskState> {
  const read = Described.parse(
    await clients.ecs.send(new DescribeTasksCommand({ cluster: copy.clusterArn, tasks: [task] }), {
      abortSignal,
    }),
  )
  const found = read.tasks?.[0]
  if (found === undefined) return { kind: 'MISSING' }
  if (found.lastStatus !== 'STOPPED') return { kind: 'RUNNING' }
  const container = found.containers?.find(({ name }) => name === COPY_CONTAINER)
  return { kind: 'STOPPED', exitCode: container?.exitCode ?? null }
}

/** The text of an object in the region's state bucket, or null when there is none. */
async function stateText({ clients, abortSignal }: Session, at: Where, key: string) {
  const object = { Bucket: stateBucketName(at.account, at.region), Key: key }
  try {
    const found = await clients.state.send(new GetObjectCommand(object), { abortSignal })
    return (await found.Body?.transformToString()) ?? ''
  } catch (error) {
    if (isNamed(error, 'NoSuchKey')) return null
    throw error
  }
}

async function resultOf(session: Session, at: Where, run: string): Promise<unknown> {
  const text = await stateText(session, at, runResultKey(at.company, run))
  if (text === null) return null
  try {
    const read = Written.safeParse(JSON.parse(text))
    return read.success ? read.data : null
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

async function findTask(
  { clients, abortSignal }: Session,
  copy: AwsConfig['copy'],
  startedBy: LakeRunId | TreatmentRunId,
) {
  for (const desiredStatus of ['RUNNING', 'STOPPED'] as const) {
    const read = Listed.parse(
      await clients.ecs.send(
        new ListTasksCommand({ cluster: copy.clusterArn, startedBy, desiredStatus }),
        { abortSignal },
      ),
    )
    const [task] = read.taskArns ?? []
    if (task !== undefined) return task
  }
  return null
}

/** The `StopTask` request, shared with `scripts/record-aws.ts`. */
export function stopTaskInput(copy: AwsConfig['copy'], task: string) {
  return { cluster: copy.clusterArn, task, reason: 'conexus: stopped by the Hub' } as const
}

async function stopTask({ clients, abortSignal }: Session, copy: AwsConfig['copy'], task: TaskArn) {
  try {
    await clients.ecs.send(new StopTaskCommand(stopTaskInput(copy, task)), { abortSignal })
  } catch (error) {
    if (!isNamed(error, 'InvalidParameterException') || !/not found/i.test(String(error)))
      throw error
  }
}

/** The `PutParameter` request of a round, shared with `scripts/record-aws.ts`. */
export function putRunInput(run: { name: RunParameter; spec: string }) {
  return {
    Name: run.name,
    Value: run.spec,
    Type: 'SecureString',
    Tier: 'Intelligent-Tiering',
    Overwrite: true,
  } as const satisfies PutParameterCommandInput
}

async function deleteParameter({ clients, abortSignal }: Session, name: RunParameter) {
  try {
    await clients.ssm.send(new DeleteParameterCommand({ Name: name }), { abortSignal })
  } catch (error) {
    if (!isNamed(error, 'ParameterNotFound')) throw error
  }
}

async function started(
  attempt: Attempt,
  at: Where,
  input: ReturnType<typeof taskInput>,
): Promise<AwsAnswer<TaskArn>> {
  const answer = await attempt('RunTask', at, (session) => runTask(session, input))
  if (answer.kind !== 'DONE') return answer
  return answer.value.kind === 'STARTED'
    ? { kind: 'DONE', value: answer.value.task }
    : { kind: 'REFUSED', code: answer.value.reason }
}

const Logged = z.object({
  events: z.array(z.object({ timestamp: z.int(), message: z.string() })).optional(),
})

/** A task's stream is `<prefix>/<container>/<task id>` (the `awslogs` driver of the copy task). */
async function taskLog({ clients, abortSignal }: Session, task: TaskArn) {
  const answer = await clients.logs.send(
    new GetLogEventsCommand({
      logGroupName: COPY_LOG_GROUP,
      logStreamName: `${COPY_CONTAINER}/${COPY_CONTAINER}/${task.slice(task.lastIndexOf('/') + 1)}`,
      // The newest events: a failure is at the end of a stream longer than one answer.
      startFromHead: false,
    }),
    { abortSignal },
  )
  return (Logged.parse(answer).events ?? []).map((event) => ({
    at: event.timestamp,
    message: event.message,
  }))
}

/** The copy's tasks and round parameters over one `Attempt`, which owns the sessions (C56). */
export function copyTasks(attempt: Attempt, copy: AwsConfig['copy']): CopyTasks {
  return {
    putRun: (at, run) =>
      attempt('PutParameter', at, async ({ clients, abortSignal }) => {
        await clients.ssm.send(new PutParameterCommand(putRunInput(run)), { abortSignal })
      }),
    deleteRun: (at, name) =>
      attempt('DeleteParameter', at, (session) => deleteParameter(session, name)),
    start: (at, run) => started(attempt, at, runTaskInput(copy, run)),
    treat: (at, run) => started(attempt, at, treatTaskInput(copy, at, run)),
    putObject: (at, { key, body }) =>
      attempt('PutObject', at, async ({ clients, abortSignal }) => {
        const Bucket = stateBucketName(at.account, at.region)
        const object = { Bucket, Key: key, Body: body, ContentType: 'application/json' }
        await clients.state.send(new PutObjectCommand(object), { abortSignal })
      }),
    result: (at, run) => attempt('GetObject', at, (session) => resultOf(session, at, run)),
    progress: (at, run) =>
      attempt('GetObject', at, (session) =>
        stateText(session, at, runProgressKey(at.company, run)),
      ),
    stop: (at, task) => attempt('StopTask', at, (session) => stopTask(session, copy, task)),
    state: (at, task) => attempt('DescribeTasks', at, (session) => taskState(session, copy, task)),
    log: (at, task) => attempt('GetLogEvents', at, (session) => taskLog(session, task)),
    find: (at, startedBy) =>
      attempt('ListTasks', at, (session) => findTask(session, copy, startedBy)),
  }
}
