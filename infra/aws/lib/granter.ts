import type { Stack, aws_s3tables as s3tables } from 'aws-cdk-lib'
import { Duration, aws_iam as iam, aws_lakeformation as lakeformation } from 'aws-cdk-lib'
import { catalogChain, LAKE_GRANT_ACTIONS } from './actions.ts'
import { BOUNDARY, GRANTER_SUFFIX, HUB_ROLE, TAG_COMPANY } from './names.ts'

/** What the granter holds and may grant on a lake's tables, and so what a reader may hold there. */
const READ_GRANTS = ['SELECT', 'DESCRIBE']

/**
 * The lake's granter: the one principal with the grant option on its read areas, so Lake Formation
 * itself keeps one company's grants and listings inside that company's lake (card #1647, the
 * founder's option (b) of 2026-12-09). It trusts only the Hub's role, in a session already tagged
 * with this company and asking for this company's tag alone; the Hub's policy lets a session enter
 * only the granter of the lake it carries.
 */
export function granterRole(stack: Stack, name: string, company: string): iam.Role {
  function glue(resource: string): string {
    return `arn:${stack.partition}:glue:${stack.region}:${stack.account}:${resource}`
  }
  const account = new iam.AccountRootPrincipal()
  const theHub = {
    ArnEquals: {
      'aws:PrincipalArn': `arn:${stack.partition}:iam::${stack.account}:role/${HUB_ROLE}`,
    },
  }
  const thisCompany = {
    [`aws:PrincipalTag/${TAG_COMPANY}`]: company,
    [`aws:RequestTag/${TAG_COMPANY}`]: company,
  }
  const granter = new iam.Role(stack, 'Granter', {
    roleName: `${name}${GRANTER_SUFFIX}`,
    maxSessionDuration: Duration.hours(1),
    permissionsBoundary: iam.ManagedPolicy.fromManagedPolicyArn(
      stack,
      'GranterBoundary',
      `arn:${stack.partition}:iam::${stack.account}:policy/${BOUNDARY}`,
    ),
    assumedBy: account.withConditions({ ...theHub, StringEquals: thisCompany }),
    inlinePolicies: {
      conexus: new iam.PolicyDocument({
        statements: [
          new iam.PolicyStatement({
            sid: 'GrantInTheLake',
            actions: [...LAKE_GRANT_ACTIONS, 'lakeformation:GetDataAccess'],
            resources: ['*'],
          }),
          // A grant on a table reads the table and its ancestors in Glue (#1647, U1).
          new iam.PolicyStatement({
            sid: 'SeeTheLake',
            actions: ['glue:GetDatabase', 'glue:GetTable'],
            resources: [
              ...catalogChain(name),
              `database/s3tablescatalog/${name}/*`,
              `table/s3tablescatalog/${name}/*/*`,
            ].map(glue),
          }),
        ],
      }),
    },
  })
  granter.assumeRolePolicy?.addStatements(
    new iam.PolicyStatement({
      actions: ['sts:TagSession'],
      principals: [account],
      conditions: {
        ...theHub,
        StringEquals: thisCompany,
        'ForAllValues:StringEquals': { 'aws:TagKeys': [TAG_COMPANY] },
        Null: { 'aws:TagKeys': 'false' },
      },
    }),
  )
  return granter
}

/**
 * The granter's `SELECT, DESCRIBE` with grant option on every table of the read areas, present and
 * future: no data lake administrator (card #1647, C1). Lake Formation refuses a grant option
 * outside the permissions, so both lists carry the two.
 */
export function granterGrants(
  stack: Stack,
  granter: iam.Role,
  catalogId: string,
  areas: s3tables.CfnNamespace[],
): void {
  for (const area of areas) {
    new lakeformation.CfnPrincipalPermissions(stack, `GranterGrantsIn${area.node.id}`, {
      principal: { dataLakePrincipalIdentifier: granter.roleArn },
      resource: { table: { catalogId, databaseName: area.namespace, tableWildcard: {} } },
      permissions: READ_GRANTS,
      permissionsWithGrantOption: READ_GRANTS,
    }).addResourceDependency(area)
  }
}
