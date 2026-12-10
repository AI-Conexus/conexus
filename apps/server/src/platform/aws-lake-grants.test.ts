import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, LakeTableName } from '@conexus/hub-api'
import { TEST_AWS_ACCOUNT, TEST_AWS_REGION } from './test-aws.ts'
import { awsAt, recorded, TEST_LAKE_ID } from './test-aws-wire.ts'

// The lake, company and table the recordings name (`pnpm run record-aws grants`).
const AT = {
  company: CompanyId.parse('U3P1647CompanyFffffffffffffffff1'),
  account: TEST_AWS_ACCOUNT,
  region: TEST_AWS_REGION,
  lake: TEST_LAKE_ID,
}
const TABLE = {
  kind: 'TABLE',
  area: 'current',
  table: LakeTableName.parse('tabela_06'),
} as const

test('uma tabela com mais marcas do que cabem numa página é lida inteira, cada uma com as duas permissões', async (t) => {
  const pages = [
    'list-permissions-tabela-longa-1',
    'list-permissions-tabela-longa-2',
    'list-permissions-tabela-longa-3',
  ]
  const aws = await awsAt(t, recorded({ 'POST /ListPermissions': pages }))
  const listed = await aws.grants.list(AT, TABLE)
  assert.equal(listed.kind, 'DONE')
  if (listed.kind !== 'DONE') return
  const people = listed.value.filter(({ expression }) => expression.includes('PessoaTesteM'))
  assert.equal(people.length, 42)
  assert.ok(listed.value.every(({ permissions }) => permissions.length === 2))
})

test('uma revogação que a AWS recusa conta como falha, para a próxima rodada tentar de novo', async (t) => {
  const aws = await awsAt(
    t,
    recorded({ 'POST /BatchRevokePermissions': ['batch-revoke-permissions-inexistente'] }),
  )
  const expression = 'context.iam.principalTags.hasTag("conexus-empresa")'
  const grant = { place: TABLE, expression, permissions: ['SELECT', 'DESCRIBE'] } as const
  assert.deepEqual(await aws.grants.revoke(AT, [grant]), {
    done: 0,
    failed: 1,
    codes: ['InvalidInputException'],
  })
})
