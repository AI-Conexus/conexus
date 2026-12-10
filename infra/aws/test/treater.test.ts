import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Call } from './iam.ts'
import { allows, allowsWithin, asked, refusedGlueResources } from './iam.ts'
import { CHANGE, lake, roleOf } from './lake-model.ts'
import {
  ACCOUNT,
  actionsOf,
  find,
  REGION,
  readable,
  resourcesOf,
  statementsOf,
  trustOf,
} from './policies.ts'

test('o papel que trata nasce com o teto, a etiqueta da empresa e a confiança do que escreve', () => {
  const treater = find(lake, 'Treater')
  assert.partialDeepStrictEqual(treater.Properties, {
    RoleName: 'conexus-{LakeId}-tratador',
    PermissionsBoundary: `arn:aws:iam::${ACCOUNT}:policy/conexus-limite`,
    Tags: [{ Key: 'conexus-empresa', Value: '{CompanyId}' }],
  })
  assert.deepEqual(trustOf(treater), trustOf(find(lake, 'Writer')))
})

const GRANT_THE_MARKS = ['lakeformation:GrantPermissions', 'lakeformation:BatchGrantPermissions']

test('o papel que trata tem só as permissões da lista medida', () => {
  const treater = find(lake, 'Treater')
  const glue = `arn:aws:glue:${REGION}:${ACCOUNT}`
  const catalog = 's3tablescatalog/conexus-{LakeId}'
  const chain = [`${glue}:catalog`, `${glue}:catalog/s3tablescatalog`, `${glue}:catalog/${catalog}`]
  const read = ['glue:GetDatabase', 'glue:GetTable', 'glue:GetTables']
  assert.deepEqual(
    statementsOf(treater).map((statement) => [
      statement.Sid,
      actionsOf(statement),
      resourcesOf(statement),
      statement.Condition,
    ]),
    [
      ['ListTheAccountDatabases', ['glue:GetDatabases'], [`${glue}:catalog`], undefined],
      ['TheCompanyCatalogChain', ['glue:GetCatalog', ...read, ...CHANGE], chain, undefined],
      [
        'OpenTheTreatedAreas',
        [...read, ...CHANGE],
        [`${glue}:database/${catalog}/tratado`, `${glue}:database/${catalog}/negocio`],
        undefined,
      ],
      [
        'ChangeTheTreatedTables',
        ['glue:GetTable', 'glue:GetTables', ...CHANGE],
        [`${glue}:table/${catalog}/tratado/*`, `${glue}:table/${catalog}/negocio/*`],
        undefined,
      ],
      [
        'SwapTheTreatedTables',
        ['s3tables:GetTable', 's3tables:RenameTable'],
        ['<Bucket.TableBucketARN>/table/*'],
        { StringEquals: { 's3tables:namespace': ['tratado', 'negocio'] } },
      ],
      [
        'ReadTheCurrentTables',
        ['glue:GetDatabase', 'glue:GetTable'],
        [`${glue}:database/${catalog}/current`, `${glue}:table/${catalog}/current/*`],
        undefined,
      ],
      [undefined, ['lakeformation:GetDataAccess'], ['*'], undefined],
      ['GrantTheMarks', GRANT_THE_MARKS, ['*'], undefined],
      [
        'QueryInTheTreatmentWorkGroup',
        ['athena:StartQueryExecution', 'athena:GetQueryExecution', 'athena:GetQueryResults'],
        [`arn:aws:athena:${REGION}:${ACCOUNT}:workgroup/conexus-{LakeId}-tratamento`],
        undefined,
      ],
      [
        'ReadTheCompanyTreatment',
        ['s3:GetObject'],
        [`arn:aws:s3:::conexus-estado-${ACCOUNT}-${REGION}/tratamento/{CompanyId}/*`],
        undefined,
      ],
      [
        'WriteTheRunResults',
        ['s3:PutObject'],
        [`arn:aws:s3:::conexus-estado-${ACCOUNT}-${REGION}/{CompanyId}/runs/*`],
        undefined,
      ],
    ],
  )
})

test('o que trata não toca raw, não muda current, não lê parâmetro nem outra empresa', () => {
  const company = 'EmpresaTesteA0000000000000000001'
  const treater = roleOf('Treater', 'lagodeaaaaaa', company)
  const boundary = statementsOf(find(platform, 'Boundary'))
  const bucket = 'conexus-lagodeaaaaaa'
  for (const area of ['tratado', 'negocio']) {
    for (const action of CHANGE) {
      const call = { action, bucket, area }
      assert.deepEqual(refusedGlueResources(treater, call), [], `${action} ${area}`)
      assert.deepEqual(refusedGlueResources(boundary, call), [], `${action} ${area}`)
    }
  }
  const glue = `arn:aws:glue:${REGION}:${ACCOUNT}`
  const own = `s3tablescatalog/${bucket}`
  for (const area of ['raw', 'current']) {
    for (const action of CHANGE) {
      assert.deepEqual(
        refusedGlueResources(treater, { action, bucket, area }),
        [`${glue}:database/${own}/${area}`, `${glue}:table/${own}/${area}/notas`],
        `${action} ${area}`,
      )
    }
  }
  const raw = `${glue}:table/s3tablescatalog/${bucket}/raw/notas`
  assert.equal(allows(treater, asked('glue:GetTable', raw)), false)
  const ssm = `arn:aws:ssm:${REGION}:${ACCOUNT}:parameter/conexus/copia/${company}/rodada`
  assert.equal(allows(treater, asked('ssm:GetParameter', ssm)), false)
  const state = `arn:aws:s3:::conexus-estado-${ACCOUNT}-${REGION}`
  const other = 'EmpresaTesteB0000000000000000002'
  const spec = `${state}/tratamento/${company}/rodada.json`
  assert.equal(allowsWithin(treater, boundary, asked('s3:GetObject', spec)), true)
  const refused = [
    asked('s3:GetObject', `${state}/tratamento/${other}/rodada.json`),
    asked('s3:GetObject', `${state}/${company}/ligacao/state.json`),
    asked('s3:PutObject', spec),
    asked('s3:DeleteObject', spec),
  ]
  for (const call of refused) {
    assert.equal(allows(treater, call), false, `${call.action} ${call.resource}`)
  }
  const workgroup = `arn:aws:athena:${REGION}:${ACCOUNT}:workgroup/${bucket}`
  assert.equal(allows(treater, asked('athena:StartQueryExecution', workgroup)), false)
  assert.ok(!treater.flatMap(actionsOf).some((action) => /^(ssm|iam|sts):/.test(action)))
})

const platform = readable('platform')
const BUCKET = '<Bucket.TableBucketARN>'

function onATable(action: string, namespace: string): Call {
  const context = { 's3tables:namespace': namespace }
  return { ...asked(action, `${BUCKET}/table/0b8f`), context }
}

test('a troca: o que trata renomeia só tabela de tratado e negocio, e o que escreve nunca', () => {
  const treater = statementsOf(find(lake, 'Treater'))
  const writer = statementsOf(find(lake, 'Writer'))
  for (const action of ['s3tables:GetTable', 's3tables:RenameTable']) {
    for (const area of ['tratado', 'negocio']) {
      assert.equal(allows(treater, onATable(action, area)), true, `${action} ${area}`)
    }
    for (const area of ['raw', 'current']) {
      assert.equal(allows(treater, onATable(action, area)), false, `${action} ${area}`)
    }
  }
  for (const action of ['s3tables:DeleteTable', 's3tables:CreateTable', 's3tables:PutTableData']) {
    assert.equal(allows(treater, onATable(action, 'tratado')), false, action)
  }
  for (const area of ['raw', 'current', 'tratado', 'negocio']) {
    assert.equal(allows(writer, onATable('s3tables:RenameTable', area)), false, `escritor ${area}`)
  }
})

test('o que trata acha o banco current, e não o raw: a tabela que falta volta como ausente, não como acesso negado', () => {
  const treater = roleOf('Treater', 'lagodeaaaaaa', 'EmpresaTesteA0000000000000000001')
  const boundary = statementsOf(find(platform, 'Boundary'))
  function database(area: string) {
    const catalog = 's3tablescatalog/conexus-lagodeaaaaaa'
    return asked(
      'glue:GetDatabase',
      `arn:aws:glue:${REGION}:${ACCOUNT}:database/${catalog}/${area}`,
    )
  }
  assert.equal(allowsWithin(treater, boundary, database('current')), true)
  assert.equal(allows(treater, database('raw')), false)
})

test('o que trata lê current; cria, lê e apaga em tratado e negocio pelo Lake Formation, e nada em raw', () => {
  const principal = { DataLakePrincipalIdentifier: '<Treater.Arn>' }
  const catalogId = `${ACCOUNT}:s3tablescatalog/conexus-{LakeId}`
  const grants = Object.values(lake)
    .map((resource) => resource.Properties)
    .filter((properties) => JSON.stringify(properties.Principal) === JSON.stringify(principal))
  function database(name: string) {
    return { Database: { CatalogId: catalogId, Name: name } }
  }
  function granted(resource: unknown, permissions: string[], withGrantOption: string[] = []) {
    return {
      Permissions: permissions,
      PermissionsWithGrantOption: withGrantOption,
      Principal: principal,
      Resource: resource,
    }
  }
  const marks = ['SELECT', 'DESCRIBE']
  assert.deepEqual(grants, [
    granted(database('current'), ['DESCRIBE']),
    granted({ Table: { CatalogId: catalogId, DatabaseName: 'current', TableWildcard: {} } }, [
      'SELECT',
      'DESCRIBE',
    ]),
    granted(database('tratado'), ['DESCRIBE', 'CREATE_TABLE']),
    granted(
      { Table: { CatalogId: catalogId, DatabaseName: 'tratado', TableWildcard: {} } },
      ['SELECT', 'DESCRIBE', 'DROP'],
      marks,
    ),
    granted(database('negocio'), ['DESCRIBE', 'CREATE_TABLE']),
    granted(
      { Table: { CatalogId: catalogId, DatabaseName: 'negocio', TableWildcard: {} } },
      ['SELECT', 'DESCRIBE', 'DROP'],
      marks,
    ),
  ])
  assert.deepEqual(find(lake, 'TreatWorkGroup').Properties, {
    Name: 'conexus-{LakeId}-tratamento',
    RecursiveDeleteOption: true,
    WorkGroupConfiguration: {
      EnforceWorkGroupConfiguration: true,
      PublishCloudWatchMetricsEnabled: false,
      BytesScannedCutoffPerQuery: 10 * 1024 ** 3,
      EngineVersion: { SelectedEngineVersion: 'AUTO' },
      ManagedQueryResultsConfiguration: { Enabled: true },
    },
  })
})

test('o teto deixa renomear tabela só em tratado e negocio de um lago, e nunca em raw ou current', () => {
  const boundary = statementsOf(find(platform, 'Boundary'))
  const table = `arn:aws:s3tables:${REGION}:${ACCOUNT}:bucket/conexus-lagodeaaaaaa/table/0b8f`
  function renaming(namespace: string, resource = table) {
    const context = { 's3tables:namespace': namespace }
    return allows(boundary, { ...asked('s3tables:RenameTable', resource), context })
  }
  assert.equal(renaming('tratado'), true)
  assert.equal(renaming('negocio'), true)
  assert.equal(renaming('raw'), false)
  assert.equal(renaming('current'), false)
  assert.equal(renaming('tratado', table.replace('conexus-lagodeaaaaaa', 'outro-deposito')), false)
})

function inTheTreatedArea(action: string): Record<string, string> | undefined {
  return action.startsWith('s3tables:') ? { 's3tables:namespace': 'tratado' } : undefined
}

test('o teto cobre cada permissão do papel que trata', () => {
  const boundary = statementsOf(find(platform, 'Boundary'))
  const treater = statementsOf(find(readable('lake'), 'Treater'))
  const refused = treater.flatMap((statement) =>
    actionsOf(statement).flatMap((action) =>
      resourcesOf(statement)
        .map((resource) =>
          resource
            .replaceAll(
              '<Bucket.TableBucketARN>',
              `arn:aws:s3tables:${REGION}:${ACCOUNT}:bucket/conexus-lagodeaaaaaa`,
            )
            .replaceAll('{LakeId}', 'lagodeaaaaaa')
            .replaceAll('{CompanyId}', 'EmpresaTesteA0000000000000000001')
            .replace(/\*$/, 'notas'),
        )
        .filter(
          (resource) =>
            !allows(boundary, { ...asked(action, resource), context: inTheTreatedArea(action) }),
        )
        .map((resource) => `${action} ${resource}`),
    ),
  )
  assert.deepEqual(refused, [])
})

test('as marcas: o teto e o papel deixam o que trata conceder de novo depois da troca, e só pelo Lake Formation', () => {
  const boundary = statementsOf(find(platform, 'Boundary'))
  const treater = roleOf('Treater', 'lagodeaaaaaa', 'EmpresaTesteA0000000000000000001')
  for (const action of GRANT_THE_MARKS) {
    assert.equal(allowsWithin(treater, boundary, asked(action, '*')), true, action)
  }
  for (const action of ['lakeformation:RevokePermissions', 'lakeformation:PutDataLakeSettings']) {
    assert.equal(allows(treater, asked(action, '*')), false, action)
  }
})
