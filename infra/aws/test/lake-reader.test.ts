import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Call } from './iam.ts'
import { mayAssume } from './iam.ts'
import { lake } from './lake-model.ts'
import type { Statement } from './policies.ts'
import { ACCOUNT, find, readable, statementsOf, trustOf } from './policies.ts'

const HUB = `arn:aws:iam::${ACCOUNT}:role/conexus-hub`
const A = 'EmpresaTesteA0000000000000000001'
const B = 'EmpresaTesteB0000000000000000002'

test('as etiquetas: o leitor só confia no Hub com a empresa, a pessoa e, além delas, só gestor e times', () => {
  const thisCompany = {
    'aws:PrincipalTag/conexus-empresa': '{CompanyId}',
    'aws:RequestTag/conexus-empresa': '{CompanyId}',
  }
  const common = {
    Effect: 'Allow',
    Principal: { AWS: `arn:aws:iam::${ACCOUNT}:root` },
  }
  assert.deepEqual(trustOf(find(lake, 'Reader')), [
    {
      ...common,
      Action: 'sts:AssumeRole',
      Condition: {
        ArnEquals: { 'aws:PrincipalArn': HUB },
        StringEquals: thisCompany,
        Null: { 'aws:RequestTag/conexus-leitor': 'false' },
      },
    },
    {
      ...common,
      Action: 'sts:TagSession',
      Condition: {
        ArnEquals: { 'aws:PrincipalArn': HUB },
        StringEquals: thisCompany,
        'ForAllValues:StringLike': {
          'aws:TagKeys': ['conexus-empresa', 'conexus-leitor', 'conexus-gestor', 'conexus-g-*'],
        },
        Null: { 'aws:TagKeys': 'false' },
      },
    },
  ])
})

/** The reader of one company's lake, as IAM would hold it once the stack exists. */
function readerOf(company: string): Statement[] {
  return JSON.parse(
    JSON.stringify(trustOf(find(lake, 'Reader'))).replaceAll('{CompanyId}', company),
  )
}

function asks(session: string, reader: string, tags: Record<string, string>) {
  return ['sts:AssumeRole', 'sts:TagSession'].map((action) => ({
    action,
    resource: `arn:aws:iam::${ACCOUNT}:role/conexus-${reader}-leitor`,
    principalArn: HUB,
    principalTags: { 'conexus-empresa': session },
    requestTags: tags,
  }))
}

function assumes(identity: Statement[], calls: Call[], trust: Statement[]): boolean {
  return calls.every((call) => mayAssume(trust, identity, call))
}

test('a sessão de A assume só o leitor de A, com a pessoa, e além dela só gestor e times', () => {
  const hub = statementsOf(find(readable('platform'), 'HubRole'))
  const ofA = { 'conexus-empresa': A, 'conexus-leitor': 'r1' }
  const ofB = { 'conexus-empresa': B, 'conexus-leitor': 'r1' }
  assert.equal(assumes(hub, asks(A, 'lagodeaaaaaa', ofA), readerOf(A)), true)
  const manager = { ...ofA, 'conexus-gestor': '1', 'conexus-g-t1': '1', 'conexus-g-t2': '1' }
  assert.equal(assumes(hub, asks(A, 'lagodeaaaaaa', manager), readerOf(A)), true)

  assert.equal(assumes(hub, asks(A, 'lagodebbbbbb', ofB), readerOf(B)), false)
  assert.equal(assumes(hub, asks(A, 'lagodebbbbbb', ofA), readerOf(B)), false)
  assert.equal(assumes(hub, asks(A, 'lagodeaaaaaa', ofB), readerOf(A)), false)
  assert.equal(assumes(hub, asks(A, 'lagodeaaaaaa', { 'conexus-empresa': A }), readerOf(A)), false)
  for (const third of ['conexus-outra', 'conexus-lago', 'conexus-gx', 'outra-g-t1']) {
    const tags = { ...ofA, [third]: 'x' }
    assert.equal(assumes(hub, asks(A, 'lagodeaaaaaa', tags), readerOf(A)), false, third)
  }
  const writer = asks(A, 'lagodeaaaaaa', ofA).map((call) => ({
    ...call,
    resource: call.resource.replace('-leitor', '-escritor'),
  }))
  assert.equal(assumes(hub, writer, readerOf(A)), false)
})
