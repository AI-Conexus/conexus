import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allows, asked } from './iam.ts'
import { LAKE_FORMATION_GRANTS, lake } from './lake-model.ts'
import { ACCOUNT, find, readable, statementsOf } from './policies.ts'

const platform = readable('platform')
const service = statementsOf(find(platform, 'ServiceRole'))

test('o concedente de um lago antigo ainda se apaga com o lago, e não se cria nem se muda', () => {
  const granter = `arn:aws:iam::${ACCOUNT}:role/conexus-lagodeaaaaaa-concede`
  for (const [action, held] of [
    ['iam:GetRole', true],
    ['iam:GetRolePolicy', true],
    ['iam:ListRolePolicies', true],
    ['iam:ListAttachedRolePolicies', true],
    ['iam:DeleteRolePolicy', true],
    ['iam:DeleteRole', true],
    ['iam:CreateRole', false],
    ['iam:PutRolePolicy', false],
    ['iam:UpdateRole', false],
    ['iam:UpdateAssumeRolePolicy', false],
  ] as const) {
    assert.equal(allows(service, asked(action, granter)), held, action)
  }
})

test('ninguém concede a um leitor: só o CloudFormation, que escreve a receita, concede, revoga e lista', () => {
  const holders = Object.entries({ ...platform, ...lake })
    .filter(([, { Type }]) => Type === 'AWS::IAM::Role' || Type === 'AWS::IAM::ManagedPolicy')
    .filter(([, resource]) =>
      statementsOf(resource).some(
        (statement) =>
          statement.Effect === 'Allow' &&
          LAKE_FORMATION_GRANTS.some((action) =>
            allows([{ ...statement, Condition: undefined, Resource: '*' }], asked(action, '*')),
          ),
      ),
    )
    .map(([name]) => name.replace(/[0-9A-F]{8}$/, ''))
  assert.deepEqual(holders, ['ServiceRole'])
  const grantable = Object.values(lake).filter(
    ({ Properties }) =>
      Array.isArray(Properties.PermissionsWithGrantOption) &&
      Properties.PermissionsWithGrantOption.length > 0,
  )
  assert.deepEqual(grantable, [])
  assert.ok(!JSON.stringify(lake).includes('-concede'))
})
