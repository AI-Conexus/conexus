import type { Stack } from 'aws-cdk-lib'
import {
  CfnOutput,
  CfnParameter,
  Duration,
  aws_ec2 as ec2,
  aws_ecr as ecr,
  aws_ecs as ecs,
  aws_events as events,
  aws_iam as iam,
  aws_logs as logs,
  RemovalPolicy,
  aws_s3 as s3,
  aws_sqs as sqs,
  aws_events_targets as targets,
} from 'aws-cdk-lib'
import {
  COPY_CLUSTER,
  COPY_CONTAINER,
  COPY_DEAD_LETTERS,
  COPY_EXECUTION_ROLE,
  COPY_LOGS,
  COPY_QUEUE,
  COPY_REPOSITORY,
  COPY_TASK_FAMILY,
  stateBucket,
} from './names.ts'

export type CopyPlatform = {
  cluster: ecs.Cluster
  taskFamily: string
  queue: sqs.Queue
  executionRole: iam.Role
}

/**
 * The copy task's platform (decision 0076, card T.6, T.14): public subnets with no NAT, the cluster,
 * the one task definition of 1 vCPU and 2 GB on x86 with no task role (the Hub passes the company's
 * writer or treatment role on each `RunTask`) and one environment value, the stopping points'
 * bucket, pointing by digest at the image the Release published to the preparation's repository, and
 * the queue where the rule's `STOPPED` event waits for the Hub.
 */
export function copyPlatform(stack: Stack): CopyPlatform {
  const digest = new CfnParameter(stack, 'CopyImageDigest', {
    type: 'String',
    allowedPattern: '^sha256:[a-f0-9]{64}$',
  })
  const { network, outbound } = copyNetwork(stack)
  const cluster = new ecs.Cluster(stack, 'CopyCluster', {
    clusterName: COPY_CLUSTER,
    vpc: network,
  })
  const repository = ecr.Repository.fromRepositoryName(stack, 'CopyRepository', COPY_REPOSITORY)
  const taskLogs = new logs.LogGroup(stack, 'CopyLogs', { logGroupName: COPY_LOGS })
  const state = stoppingPoints(stack)
  const executionRole = new iam.Role(stack, 'CopyExecutionRole', {
    roleName: COPY_EXECUTION_ROLE,
    assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com').withConditions({
      StringEquals: { 'aws:SourceAccount': stack.account },
    }),
  })
  repository.grantPull(executionRole)
  taskLogs.grantWrite(executionRole)
  new ecs.CfnTaskDefinition(stack, 'CopyTask', {
    family: COPY_TASK_FAMILY,
    requiresCompatibilities: ['FARGATE'],
    networkMode: 'awsvpc',
    cpu: '1024',
    memory: '2048',
    runtimePlatform: { cpuArchitecture: 'X86_64', operatingSystemFamily: 'LINUX' },
    executionRoleArn: executionRole.roleArn,
    containerDefinitions: [
      {
        name: COPY_CONTAINER,
        image: repository.repositoryUriForDigest(digest.valueAsString),
        essential: true,
        environment: [{ name: 'CONEXUS_STATE_URI', value: `s3://${state.bucketName}` }],
        linuxParameters: { initProcessEnabled: true },
        logConfiguration: {
          logDriver: 'awslogs',
          options: {
            'awslogs-group': taskLogs.logGroupName,
            'awslogs-region': stack.region,
            'awslogs-stream-prefix': 'copia',
          },
        },
      },
    ],
  })
  const queue = copyQueue(stack, cluster)
  new CfnOutput(stack, 'CopyClusterArn', { value: cluster.clusterArn })
  new CfnOutput(stack, 'CopyTaskFamily', { value: COPY_TASK_FAMILY })
  new CfnOutput(stack, 'CopyQueueUrl', { value: queue.queueUrl })
  new CfnOutput(stack, 'CopySubnets', {
    value: network.publicSubnets.map((subnet) => subnet.subnetId).join(','),
  })
  new CfnOutput(stack, 'CopySecurityGroup', { value: outbound.securityGroupId })
  return { cluster, taskFamily: COPY_TASK_FAMILY, queue, executionRole }
}

/** Meltano writes the state at every `STATE` line: an older version is kept this long, then goes. */
const STATE_VERSION_DAYS = 30

/**
 * Where Meltano keeps each connection's stopping point (card T.1): `<company>/<connection>/`, which
 * only the company's writer role reads and writes (`writer.ts`). Kept when the stack goes.
 */
function stoppingPoints(stack: Stack): s3.Bucket {
  return new s3.Bucket(stack, 'StoppingPoints', {
    bucketName: stateBucket(stack.account, stack.region),
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    versioned: true,
    lifecycleRules: [{ noncurrentVersionExpiration: Duration.days(STATE_VERSION_DAYS) }],
    removalPolicy: RemovalPolicy.RETAIN,
  })
}

function copyNetwork(stack: Stack): { network: ec2.Vpc; outbound: ec2.SecurityGroup } {
  const network = new ec2.Vpc(stack, 'CopyNetwork', {
    natGateways: 0,
    maxAzs: 2,
    subnetConfiguration: [{ name: 'publica', subnetType: ec2.SubnetType.PUBLIC }],
    restrictDefaultSecurityGroup: false,
  })
  const outbound = new ec2.SecurityGroup(stack, 'CopyOutbound', {
    vpc: network,
    allowAllOutbound: false,
    description: 'conexus copia: only HTTPS out',
  })
  outbound.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443))
  // The publisher writes the apps' data into the company's Postgres (0079); a changed
  // description would replace the group, so it keeps the old one.
  outbound.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(5432))
  return { network, outbound }
}

/**
 * Where the cluster's stops wait for the Hub: the rule is the only sender, and a message the Hub
 * fails three times goes to the dead letters (T.14). The task's result is not here: it waits in the
 * state bucket, under the company's `runs/` prefix.
 */
function copyQueue(stack: Stack, cluster: ecs.Cluster): sqs.Queue {
  const deadLetters = new sqs.Queue(stack, 'CopyDeadLetters', {
    queueName: COPY_DEAD_LETTERS,
    retentionPeriod: Duration.days(14),
    encryption: sqs.QueueEncryption.SQS_MANAGED,
    enforceSSL: true,
  })
  const queue = new sqs.Queue(stack, 'CopyQueue', {
    queueName: COPY_QUEUE,
    retentionPeriod: Duration.days(14),
    encryption: sqs.QueueEncryption.SQS_MANAGED,
    enforceSSL: true,
    deadLetterQueue: { queue: deadLetters, maxReceiveCount: 3 },
  })
  new events.Rule(stack, 'CopyStopped', {
    eventPattern: {
      source: ['aws.ecs'],
      detailType: ['ECS Task State Change'],
      detail: { clusterArn: [cluster.clusterArn], lastStatus: ['STOPPED'] },
    },
    targets: [new targets.SqsQueue(queue, { deadLetterQueue: deadLetters })],
  })
  return queue
}
