import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Call } from './iam.ts'
import { allows, asked, mayAssume } from './iam.ts'
import { lake } from './lake-model.ts'
import type { Statement } from './policies.ts'
import {
  ACCOUNT,
  actionsOf,
  bySid,
  find,
  REGION,
  readable,
  statementsOf,
  trustOf,
} from './policies.ts'

const platform = readable('platform')
const hub = statementsOf(find(platform, 'HubRole'))
const SESSION_COMPANY = ['$', '{aws:PrincipalTag/conexus-empresa}'].join('')
const SESSION_LAKE = ['$', '{aws:PrincipalTag/conexus-lago}'].join('')
const GLUE = `arn:aws:glue:${REGION}:${ACCOUNT}`
const HUB = `arn:aws:iam::${ACCOUNT}:role/conexus-hub`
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

test('o Hub concede só pelo concedente: entra no leitor e no concedente do lago da sessão, com a empresa da sessão', () => {
  const withTheSessionCompany = {
    StringEquals: { 'aws:RequestTag/conexus-empresa': SESSION_COMPANY },
  }
  assert.deepEqual(bySid(hub, 'EnterTheReaderWithTheSessionCompany'), {
    Sid: 'EnterTheReaderWithTheSessionCompany',
    Effect: 'Allow',
    Action: ['sts:AssumeRole', 'sts:TagSession'],
    Resource: `arn:aws:iam::${ACCOUNT}:role/conexus-*-leitor`,
    Condition: withTheSessionCompany,
  })
  assert.deepEqual(bySid(hub, 'EnterTheGranterOfTheSessionLake'), {
    Sid: 'EnterTheGranterOfTheSessionLake',
    Effect: 'Allow',
    Action: ['sts:AssumeRole', 'sts:TagSession'],
    Resource: `arn:aws:iam::${ACCOUNT}:role/conexus-${SESSION_LAKE}-concede`,
    Condition: withTheSessionCompany,
  })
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

test('a cerca do lago: o Hub lista e apaga tabela só no depósito do lago da sessão', () => {
  const tables = `arn:aws:s3tables:${REGION}:${ACCOUNT}:bucket`
  for (const action of ['s3tables:ListTables', 's3tables:DeleteTable']) {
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

test('o Hub não tem nada no Lake Formation nem no Glue: quem concede e lista é o concedente', () => {
  const own = `${GLUE}:table/s3tablescatalog/conexus-lagodeaaaaaa/tratado/notas`
  for (const action of [
    'lakeformation:ListPermissions',
    'lakeformation:GrantPermissions',
    'lakeformation:RevokePermissions',
    'lakeformation:GetDataAccess',
  ]) {
    assert.equal(allows(hub, ofSession(action, '*', 'lagodeaaaaaa')), false, action)
  }
  assert.equal(allows(hub, ofSession('glue:GetTable', own, 'lagodeaaaaaa')), false)
  assert.ok(!hub.flatMap(actionsOf).some((action) => /^(lakeformation|glue):/.test(action)))
})

/** The granter of one company's lake, as IAM would hold it once the stack exists. */
function granterOf(company: string): Statement[] {
  return JSON.parse(
    JSON.stringify(trustOf(find(lake, 'Granter'))).replaceAll('{CompanyId}', company),
  )
}

function entering(
  lakeId: string,
  sessionLake: string | undefined,
  requestTags: Record<string, string>,
) {
  const principalTags: Record<string, string> = { 'conexus-empresa': COMPANY_A }
  if (sessionLake !== undefined) principalTags['conexus-lago'] = sessionLake
  return ['sts:AssumeRole', 'sts:TagSession'].map((action) => ({
    action,
    resource: `arn:aws:iam::${ACCOUNT}:role/conexus-${lakeId}-concede`,
    principalArn: HUB,
    principalTags,
    requestTags,
  }))
}

function enters(calls: Call[], trust: Statement[]): boolean {
  return calls.every((call) => mayAssume(trust, hub, call))
}

test('a porta do concedente: a sessão entra só no concedente do próprio lago, da própria empresa', () => {
  const ofA = { 'conexus-empresa': COMPANY_A }
  assert.equal(enters(entering('lagodeaaaaaa', 'lagodeaaaaaa', ofA), granterOf(COMPANY_A)), true)
  // The session names the neighbour's lake: the Hub's policy lets it ask, the granter's trust refuses.
  assert.equal(enters(entering('lagodebbbbbb', 'lagodebbbbbb', ofA), granterOf(COMPANY_B)), false)
  assert.equal(enters(entering('lagodebbbbbb', 'lagodeaaaaaa', ofA), granterOf(COMPANY_A)), false)
  assert.equal(enters(entering('lagodeaaaaaa', undefined, ofA), granterOf(COMPANY_A)), false)
  const ofB = { 'conexus-empresa': COMPANY_B }
  assert.equal(enters(entering('lagodeaaaaaa', 'lagodeaaaaaa', ofB), granterOf(COMPANY_A)), false)
  const withALake = { ...ofA, 'conexus-lago': 'lagodeaaaaaa' }
  assert.equal(
    enters(entering('lagodeaaaaaa', 'lagodeaaaaaa', withALake), granterOf(COMPANY_A)),
    false,
  )
})

test('o papel do Hub não leva a etiqueta do lago: só a sessão a leva', () => {
  const tags = JSON.stringify(find(platform, 'HubRole').Properties.Tags ?? [])
  assert.ok(!tags.includes('conexus-lago'), tags)
})
