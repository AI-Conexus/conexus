import type { Stack, aws_s3 as s3 } from 'aws-cdk-lib'
import { Duration, aws_iam as iam } from 'aws-cdk-lib'
import { catalogChain } from './actions.ts'
import type { CopyPlatform } from './copy.ts'
import {
  BUCKET_PREFIX,
  COPY_CLUSTER,
  HUB_KEY_USER,
  HUB_ROLE,
  READER_SUFFIX,
  RUN_PARAMETER_PREFIX,
  stateBucket,
  TAG_COMPANY,
  TAG_LAKE,
  TEMPLATE_PREFIX,
  TREAT_SPEC_ROOT,
  TREATER_SUFFIX,
  templateBucket,
  templateUrlPattern,
  WRITER_SUFFIX,
} from './names.ts'
import type { Place } from './place.ts'

/** The template-changing actions the Hub is refused unless the address is one of ours (decision F). */
const TEMPLATE_ACTIONS = [
  'cloudformation:CreateStack',
  'cloudformation:UpdateStack',
  'cloudformation:CreateChangeSet',
  'cloudformation:CreateStackSet',
  'cloudformation:UpdateStackSet',
]

/** What the Hub grants and lists in Lake Formation; where is Lake Formation's own decision. */
const GRANT_ACTIONS = [
  'lakeformation:GrantPermissions',
  'lakeformation:RevokePermissions',
  'lakeformation:BatchGrantPermissions',
  'lakeformation:BatchRevokePermissions',
  'lakeformation:ListPermissions',
  // Every grant, revoke and list in an S3 Tables catalog reaches the catalog through it (#1647, U1).
  'lakeformation:GetDataAccess',
]

/** The session's company and lake, as IAM reads them in a resource or a condition. */
const SESSION_COMPANY = `\${aws:PrincipalTag/${TAG_COMPANY}}`
const SESSION_LAKE = `\${aws:PrincipalTag/${TAG_LAKE}}`

/**
 * The Hub's role: the base key assumes it only from the server's address, tagged with one company
 * and, for a lake's calls, its lake; the session creates only from our template, through the service
 * role, in its own company, and touches only its own lake (card #1647, the founder's Q2 and Q3).
 */
export function hubRole(
  stack: Stack,
  place: Place,
  of: { service: iam.Role; templates: s3.Bucket; copy: CopyPlatform; sourceIp: string },
): iam.Role {
  const fromTheServer = { IpAddress: { 'aws:SourceIp': of.sourceIp } }
  const keyUser = new iam.ArnPrincipal(place.iam(`user/${HUB_KEY_USER}`))
  const hub = new iam.Role(stack, 'HubRole', {
    roleName: HUB_ROLE,
    maxSessionDuration: Duration.hours(1),
    assumedBy: keyUser.withConditions({
      ...fromTheServer,
      Null: { [`aws:RequestTag/${TAG_COMPANY}`]: 'false' },
    }),
    inlinePolicies: {
      conexus: new iam.PolicyDocument({
        statements: [
          ...hubStatements(stack, place, of),
          ...lakeStatements(place),
          ...copyStatements(stack, place, of.copy),
        ],
      }),
    },
  })
  hub.assumeRolePolicy?.addStatements(
    new iam.PolicyStatement({
      actions: ['sts:TagSession'],
      principals: [keyUser],
      conditions: {
        ...fromTheServer,
        'ForAllValues:StringEquals': { 'aws:TagKeys': [TAG_COMPANY, TAG_LAKE] },
        Null: { 'aws:TagKeys': 'false' },
      },
    }),
  )
  return hub
}

function hubStatements(
  stack: Stack,
  place: Place,
  of: { service: iam.Role; templates: s3.Bucket },
): iam.PolicyStatement[] {
  const ourTemplates = templateUrlPattern(templateBucket(stack.account, stack.region), stack.region)
  const theSessionCompany = { [`aws:RequestTag/${TAG_COMPANY}`]: SESSION_COMPANY }
  const taggedWithTheSessionCompany = {
    StringEquals: { [`aws:ResourceTag/${TAG_COMPANY}`]: SESSION_COMPANY },
  }
  return [
    new iam.PolicyStatement({
      sid: 'CreateFromOurTemplateThroughTheServiceRole',
      actions: ['cloudformation:CreateStack'],
      resources: [place.lakeStacks],
      conditions: {
        StringEquals: { 'cloudformation:RoleArn': of.service.roleArn, ...theSessionCompany },
        StringLike: { 'cloudformation:TemplateUrl': ourTemplates },
      },
    }),
    new iam.PolicyStatement({
      sid: 'TagOnlyAtCreation',
      actions: ['cloudformation:TagResource'],
      resources: [place.lakeStacks],
      conditions: {
        StringEquals: { 'cloudformation:CreateAction': 'CreateStack', ...theSessionCompany },
      },
    }),
    new iam.PolicyStatement({
      sid: 'NoOtherTemplate',
      effect: iam.Effect.DENY,
      actions: TEMPLATE_ACTIONS,
      resources: ['*'],
      conditions: { StringNotLike: { 'cloudformation:TemplateUrl': ourTemplates } },
    }),
    new iam.PolicyStatement({
      sid: 'ReadAndDeleteTheSessionCompanyStack',
      actions: [
        'cloudformation:DescribeStacks',
        'cloudformation:DescribeStackEvents',
        'cloudformation:DeleteStack',
      ],
      resources: [place.lakeStacks],
      conditions: taggedWithTheSessionCompany,
    }),
    new iam.PolicyStatement({
      sid: 'PassOnlyTheServiceRole',
      actions: ['iam:PassRole'],
      resources: [of.service.roleArn],
      conditions: { StringEquals: { 'iam:PassedToService': 'cloudformation.amazonaws.com' } },
    }),
    new iam.PolicyStatement({
      sid: 'ReadOurTemplates',
      actions: ['s3:GetObject'],
      resources: [of.templates.arnForObjects(`${TEMPLATE_PREFIX}*`)],
    }),
    new iam.PolicyStatement({
      sid: 'ClearTheSessionCompanyLeftover',
      actions: [
        's3tables:GetTableBucket',
        's3tables:ListNamespaces',
        's3tables:DeleteNamespace',
        's3tables:DeleteTableBucket',
      ],
      resources: [place.lakeTableBuckets],
      conditions: taggedWithTheSessionCompany,
    }),
  ]
}

/**
 * The reader's door and the marks: the Hub enters a reader only with its session's company, grants in
 * Lake Formation, and reads in Glue only the session lake's catalog, which a grant on a table needs.
 */
function lakeStatements(place: Place): iam.PolicyStatement[] {
  return [
    new iam.PolicyStatement({
      sid: 'EnterTheReaderWithTheSessionCompany',
      actions: ['sts:AssumeRole', 'sts:TagSession'],
      resources: [place.iam(`role/${BUCKET_PREFIX}*${READER_SUFFIX}`)],
      conditions: { StringEquals: { [`aws:RequestTag/${TAG_COMPANY}`]: SESSION_COMPANY } },
    }),
    new iam.PolicyStatement({ sid: 'GrantInTheLakes', actions: GRANT_ACTIONS, resources: ['*'] }),
    new iam.PolicyStatement({
      sid: 'SeeTheSessionLake',
      actions: ['glue:GetDatabase', 'glue:GetTable'],
      resources: [
        ...catalogChain(`${BUCKET_PREFIX}${SESSION_LAKE}`),
        `database/s3tablescatalog/${BUCKET_PREFIX}${SESSION_LAKE}/*`,
        `table/s3tablescatalog/${BUCKET_PREFIX}${SESSION_LAKE}/*/*`,
      ].map((resource) => place.arn('glue', resource)),
    }),
  ]
}

function copyStatements(stack: Stack, place: Place, copy: CopyPlatform): iam.PolicyStatement[] {
  const inTheCluster = { ArnEquals: { 'ecs:cluster': copy.cluster.clusterArn } }
  const state = `arn:${stack.partition}:s3:::${stateBucket(stack.account, stack.region)}`
  return [
    new iam.PolicyStatement({
      sid: 'StartOnlyTheCopyTask',
      actions: ['ecs:RunTask'],
      resources: [place.arn('ecs', `task-definition/${copy.taskFamily}:*`)],
      conditions: inTheCluster,
    }),
    new iam.PolicyStatement({
      sid: 'StopAndReadTheCopyTasks',
      actions: ['ecs:StopTask', 'ecs:DescribeTasks', 'ecs:ListTasks'],
      resources: [
        place.arn('ecs', `task/${COPY_CLUSTER}/*`),
        place.arn('ecs', `container-instance/${COPY_CLUSTER}/*`),
      ],
      conditions: inTheCluster,
    }),
    new iam.PolicyStatement({
      sid: 'PassOnlyTheCompanyTaskRoles',
      actions: ['iam:PassRole'],
      resources: [
        place.iam(`role/${BUCKET_PREFIX}${SESSION_LAKE}${WRITER_SUFFIX}`),
        place.iam(`role/${BUCKET_PREFIX}${SESSION_LAKE}${TREATER_SUFFIX}`),
        copy.executionRole.roleArn,
      ],
      conditions: { StringEquals: { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' } },
    }),
    new iam.PolicyStatement({
      sid: 'WriteAndDeleteTheRunParameters',
      actions: ['ssm:PutParameter', 'ssm:DeleteParameter'],
      resources: [place.arn('ssm', `parameter${RUN_PARAMETER_PREFIX}${SESSION_COMPANY}/*`)],
    }),
    new iam.PolicyStatement({
      sid: 'HearTheCopyQueue',
      actions: ['sqs:ReceiveMessage', 'sqs:DeleteMessage'],
      resources: [copy.queue.queueArn],
    }),
    new iam.PolicyStatement({
      sid: 'ListAndDeleteLakeTables',
      actions: ['s3tables:ListTables', 's3tables:DeleteTable'],
      resources: [
        place.arn('s3tables', `bucket/${BUCKET_PREFIX}${SESSION_LAKE}`),
        place.arn('s3tables', `bucket/${BUCKET_PREFIX}${SESSION_LAKE}/table/*`),
      ],
    }),
    new iam.PolicyStatement({
      sid: 'ReadAndWriteTheCompanyStoppingPoints',
      actions: ['s3:GetObject', 's3:PutObject'],
      resources: [`${state}/${SESSION_COMPANY}/*`],
    }),
    // A root of its own, outside the folder the company's writer reads, writes and deletes.
    new iam.PolicyStatement({
      sid: 'WriteTheCompanyTreatmentSpecs',
      actions: ['s3:PutObject'],
      resources: [`${state}/${TREAT_SPEC_ROOT}/${SESSION_COMPANY}/*`],
    }),
    new iam.PolicyStatement({
      sid: 'ListTheCompanyStoppingPoints',
      actions: ['s3:ListBucket'],
      resources: [state],
      conditions: { StringLike: { 's3:prefix': `${SESSION_COMPANY}/*` } },
    }),
  ]
}
