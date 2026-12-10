import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { CompanyId, LakeTableName } from '@conexus/hub-api'
import { z } from 'zod'
import { awsRecording, TEST_AWS_ACCOUNT, TEST_AWS_REGION } from './test-aws.ts'
import type { Received } from './test-aws-wire.ts'
import { awsAt, recorded, session, TEST_LAKE_ID } from './test-aws-wire.ts'
import { until } from './test-until.ts'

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
  assert.equal(listed.kind === 'DONE' && listed.value.kind, 'WHOLE')
  if (listed.kind !== 'DONE' || listed.value.kind !== 'WHOLE') return
  const people = listed.value.grants.filter(({ expression }) => expression.includes('PessoaTesteM'))
  assert.equal(people.length, 42)
  assert.ok(listed.value.grants.every(({ permissions }) => permissions.length === 2))
})

test('uma tabela sem a concessão do próprio concedente esconde as marcas; uma que o lago não tem não lista nada', async (t) => {
  const pages = {
    'POST /ListPermissions': [
      'list-permissions-tabela-oculta',
      'list-permissions-tabela-oculta-fim',
      'list-permissions-tabela-ausente',
    ],
  }
  const aws = await awsAt(t, recorded(pages))
  assert.deepEqual(await aws.grants.list(AT, TABLE), { kind: 'DONE', value: { kind: 'HIDDEN' } })
  assert.deepEqual(await aws.grants.list(AT, { ...TABLE, area: 'tratado' }), {
    kind: 'DONE',
    value: { kind: 'ABSENT' },
  })
})

test('uma listagem que passa das suas páginas não é lida como inteira', async (t) => {
  const pages = Array.from({ length: 10 }, () => 'list-permissions-tabela-longa-1')
  const aws = await awsAt(t, recorded({ 'POST /ListPermissions': pages }))
  assert.deepEqual(await aws.grants.list(AT, TABLE), { kind: 'NO_ANSWER' })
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

const Batch = z.object({ Entries: z.array(z.object({ Id: z.string() })) })

function sizesOf(received: readonly Received[]) {
  return received.map(({ body }) => Batch.parse(JSON.parse(body)).Entries.length)
}

test('as marcas de uma tabela vão em lotes de 10, um depois do outro, pois dois lotes juntos na mesma tabela falham', async (t) => {
  const aws = await awsAt(
    t,
    (received) => {
      if (received.action === 'AssumeRole') return session()
      const [size] = sizesOf([received])
      return size === 10 ? 'SILENT' : awsRecording('batch-grant-permissions')
    },
    undefined,
    { requestMs: 300, callMs: 500 },
  )
  const marks = Array.from({ length: 12 }, (_, n) => ({
    place: TABLE,
    expression: `context.iam.principalTags.hasTag("conexus-g-${n}")`,
  }))
  const outcome = aws.grants.grant(AT, marks)
  await until(() => aws.of('POST /BatchGrantPermissions').length > 0, 'the first batch is sent')
  await sleep(100)
  assert.deepEqual(sizesOf(aws.of('POST /BatchGrantPermissions')), [10], 'the second waits')
  assert.deepEqual(await outcome, { done: 2, failed: 10, codes: ['NO_ANSWER'] })
})

test('o concedente concede a si as tabelas em lotes de 4, que cabem no prazo mesmo em tabelas cheias', async (t) => {
  const answers = Array.from({ length: 2 }, () => 'batch-grant-permissions')
  const aws = await awsAt(t, recorded({ 'POST /BatchGrantPermissions': answers }))
  const tables = ['tabela_01', 'tabela_02', 'tabela_03', 'tabela_04', 'tabela_05'].map((table) => ({
    ...TABLE,
    table: LakeTableName.parse(table),
  }))
  assert.deepEqual(await aws.grants.see(AT, tables), {
    sights: ['SEEN', 'SEEN', 'SEEN', 'SEEN', 'SEEN'],
    codes: [],
  })
  assert.deepEqual(sizesOf(aws.of('POST /BatchGrantPermissions')).sort(), [1, 4])
})
