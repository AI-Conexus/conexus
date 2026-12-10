import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allows, asked } from './iam.ts'
import { LAKE_FORMATION_GRANTS } from './lake-model.ts'
import { ACCOUNT, actionsOf, find, REGION, readable, statementsOf } from './policies.ts'

const platform = readable('platform')
const hub = statementsOf(find(platform, 'HubRole'))
const SESSION_COMPANY = ['$', '{aws:PrincipalTag/conexus-empresa}'].join('')
const GLUE = `arn:aws:glue:${REGION}:${ACCOUNT}`
const COMPANY_A = 'EmpresaTesteA0000000000000000001'
const COMPANY_B = 'EmpresaTesteB0000000000000000002'

/** A call of a Hub session tagged with company A and, when given, a lake. */
function ofSession(
  action: string,
  resource: string,
  lake?: string,
  context?: Record<string, string>,
) {
  const principalTags: Record<string, string> = { 'conexus-empresa': COMPANY_A }
  if (lake !== undefined) principalTags['conexus-lago'] = lake
  return { ...asked(action, resource), principalTags, context }
}

test('o Hub entra só no leitor, com a empresa da sessão, e só o CloudFormation administra o Lake Formation', () => {
  const doors = hub.filter((statement) => actionsOf(statement).includes('sts:AssumeRole'))
  assert.deepEqual(doors, [
    {
      Sid: 'EnterTheReaderWithTheSessionCompany',
      Effect: 'Allow',
      Action: ['sts:AssumeRole', 'sts:TagSession'],
      Resource: `arn:aws:iam::${ACCOUNT}:role/conexus-*-leitor`,
      Condition: { StringEquals: { 'aws:RequestTag/conexus-empresa': SESSION_COMPANY } },
    },
  ])
  const settings = Object.values(platform).filter(
    (resource) => resource.Type === 'AWS::LakeFormation::DataLakeSettings',
  )
  assert.deepEqual(
    settings.map((resource) => resource.Properties.Admins),
    [[{ DataLakePrincipalIdentifier: '<ServiceRole.Arn>' }]],
  )
})

test('o Hub passa à tarefa só o papel que escreve e o que trata, do lago da sessão', () => {
  const context = { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' }
  for (const [role, passed] of [
    ['conexus-lagodeaaaaaa-escritor', true],
    ['conexus-lagodeaaaaaa-tratador', true],
    ['conexus-lagodeaaaaaa-leitor', false],
    ['conexus-lagodebbbbbb-escritor', false],
    ['conexus-lagodebbbbbb-tratador', false],
    ['conexus-cfn', false],
  ] as const) {
    const resource = `arn:aws:iam::${ACCOUNT}:role/${role}`
    assert.equal(
      allows(hub, ofSession('iam:PassRole', resource, 'lagodeaaaaaa', context)),
      passed,
      role,
    )
    assert.equal(allows(hub, ofSession('iam:PassRole', resource, undefined, context)), false, role)
  }
})

test('a cerca do lago: o Hub lista, move e apaga tabela só no depósito do lago da sessão', () => {
  const tables = `arn:aws:s3tables:${REGION}:${ACCOUNT}:bucket`
  for (const action of ['s3tables:ListTables', 's3tables:RenameTable', 's3tables:DeleteTable']) {
    for (const [resource, allowed] of [
      [`${tables}/conexus-lagodeaaaaaa`, true],
      [`${tables}/conexus-lagodeaaaaaa/table/0b8f`, true],
      [`${tables}/conexus-lagodebbbbbb`, false],
      [`${tables}/conexus-lagodebbbbbb/table/0b8f`, false],
    ] as const) {
      assert.equal(
        allows(hub, ofSession(action, resource, 'lagodeaaaaaa')),
        allowed,
        `${action} ${resource}`,
      )
      assert.equal(allows(hub, ofSession(action, resource)), false, `${action} sem lago`)
    }
  }
})

test('a cerca da empresa: o Hub grava e apaga só os parâmetros da empresa da sessão', () => {
  const parameter = `arn:aws:ssm:${REGION}:${ACCOUNT}:parameter/conexus/copia`
  for (const action of ['ssm:PutParameter', 'ssm:DeleteParameter']) {
    assert.equal(allows(hub, ofSession(action, `${parameter}/${COMPANY_A}/rodada`)), true, action)
    assert.equal(allows(hub, ofSession(action, `${parameter}/${COMPANY_B}/rodada`)), false, action)
    assert.equal(allows(hub, ofSession(action, `${parameter}/outra`)), false, action)
  }
})

test('o Hub não tem nada no Lake Formation nem no Glue', () => {
  const own = `${GLUE}:table/s3tablescatalog/conexus-lagodeaaaaaa/silver/notas`
  for (const action of [...LAKE_FORMATION_GRANTS, 'lakeformation:GetDataAccess']) {
    assert.equal(allows(hub, ofSession(action, '*', 'lagodeaaaaaa')), false, action)
  }
  assert.equal(allows(hub, ofSession('glue:GetTable', own, 'lagodeaaaaaa')), false)
  assert.ok(!hub.flatMap(actionsOf).some((action) => /^(lakeformation|glue):/.test(action)))
})

test('o papel do Hub não leva a etiqueta do lago: só a sessão a leva', () => {
  const tags = JSON.stringify(find(platform, 'HubRole').Properties.Tags ?? [])
  assert.ok(!tags.includes('conexus-lago'), tags)
})
