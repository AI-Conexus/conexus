import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allows, asked } from './iam.ts'
import { lake } from './lake-model.ts'
import { ACCOUNT, actionsOf, find, REGION, readable, statementsOf, trustOf } from './policies.ts'

const HUB = `arn:aws:iam::${ACCOUNT}:role/conexus-hub`
const GLUE = `arn:aws:glue:${REGION}:${ACCOUNT}`
const CATALOG = 's3tablescatalog/conexus-{LakeId}'
const LAKE_GRANTS = [
  'lakeformation:GrantPermissions',
  'lakeformation:RevokePermissions',
  'lakeformation:BatchGrantPermissions',
  'lakeformation:BatchRevokePermissions',
  'lakeformation:ListPermissions',
]

test('o concedente nasce com o teto e confia só no Hub da própria empresa, que pede só a etiqueta da empresa', () => {
  const granter = find(lake, 'Granter')
  assert.partialDeepStrictEqual(granter.Properties, {
    RoleName: 'conexus-{LakeId}-concede',
    PermissionsBoundary: `arn:aws:iam::${ACCOUNT}:policy/conexus-limite`,
  })
  const common = { Effect: 'Allow', Principal: { AWS: `arn:aws:iam::${ACCOUNT}:root` } }
  const theHub = { ArnEquals: { 'aws:PrincipalArn': HUB } }
  const thisCompany = {
    'aws:PrincipalTag/conexus-empresa': '{CompanyId}',
    'aws:RequestTag/conexus-empresa': '{CompanyId}',
  }
  assert.deepEqual(trustOf(granter), [
    { ...common, Action: 'sts:AssumeRole', Condition: { ...theHub, StringEquals: thisCompany } },
    {
      ...common,
      Action: 'sts:TagSession',
      Condition: {
        ...theHub,
        StringEquals: thisCompany,
        'ForAllValues:StringEquals': { 'aws:TagKeys': ['conexus-empresa'] },
        Null: { 'aws:TagKeys': 'false' },
      },
    },
  ])
})

test('o concedente concede e lista no Lake Formation, e lê no Glue só o catálogo do próprio lago', () => {
  const granter = statementsOf(find(lake, 'Granter'))
  assert.deepEqual(
    granter.map((statement) => [statement.Sid, actionsOf(statement), statement.Resource]),
    [
      ['GrantInTheLake', [...LAKE_GRANTS, 'lakeformation:GetDataAccess'], '*'],
      [
        'SeeTheLake',
        ['glue:GetDatabase', 'glue:GetTable'],
        [
          `${GLUE}:catalog`,
          `${GLUE}:catalog/s3tablescatalog`,
          `${GLUE}:catalog/${CATALOG}`,
          `${GLUE}:database/${CATALOG}/*`,
          `${GLUE}:table/${CATALOG}/*/*`,
        ],
      ],
    ],
  )
  const ofA = JSON.parse(JSON.stringify(granter).replaceAll('{LakeId}', 'lagodeaaaaaa'))
  const other = `${GLUE}:table/s3tablescatalog/conexus-lagodebbbbbb/tratado/notas`
  assert.equal(allows(ofA, asked('glue:GetTable', other)), false)
  assert.equal(allows(ofA, asked('glue:UpdateTable', other.replace('bbbbbb', 'aaaaaa'))), false)
})

test('a opção de conceder: só o concedente concede SELECT e DESCRIBE nas tabelas das áreas lidas, e nada em raw', () => {
  const catalogId = `${ACCOUNT}:${CATALOG}`
  const grantable = Object.values(lake)
    .map((resource) => resource.Properties)
    .filter(
      (properties) =>
        Array.isArray(properties.PermissionsWithGrantOption) &&
        properties.PermissionsWithGrantOption.length > 0,
    )
  const read = ['SELECT', 'DESCRIBE']
  const granter = { DataLakePrincipalIdentifier: '<Granter.Arn>' }
  const treater = { DataLakePrincipalIdentifier: '<Treater.Arn>' }
  assert.deepEqual(
    grantable.filter((grant) => JSON.stringify(grant.Principal) !== JSON.stringify(treater)),
    ['current', 'tratado', 'negocio'].map((area) => ({
      Permissions: read,
      PermissionsWithGrantOption: read,
      Principal: granter,
      Resource: { Table: { CatalogId: catalogId, DatabaseName: area, TableWildcard: {} } },
    })),
  )
  const toTheHub = Object.values(lake).filter(
    (resource) =>
      resource.Type === 'AWS::LakeFormation::PrincipalPermissions' &&
      JSON.stringify(resource.Properties.Principal).includes('role/conexus-hub'),
  )
  assert.deepEqual(toTheHub, [])
})

test('o teto cobre cada permissão do concedente', () => {
  const boundary = statementsOf(find(readable('platform'), 'Boundary'))
  const granter = statementsOf(find(lake, 'Granter'))
  const refused = granter.flatMap((statement) =>
    actionsOf(statement).flatMap((action) =>
      [statement.Resource ?? []]
        .flat()
        .map((resource) => resource.replaceAll('{LakeId}', 'lagodeaaaaaa').replace(/\*$/, 'notas'))
        .filter((resource) => !allows(boundary, asked(action, resource)))
        .map((resource) => `${action} ${resource}`),
    ),
  )
  assert.deepEqual(refused, [])
})
