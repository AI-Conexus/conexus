import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import {
  BUCKET_PREFIX,
  GRANTER_SUFFIX,
  TAG_GROUP_PREFIX as PLATFORM_GROUP_PREFIX,
  TAG_MANAGERS as PLATFORM_MANAGERS,
  TAG_READER as PLATFORM_READER,
  READER_SUFFIX,
  RUN_RESULT_ROOT,
  TREAT_SPEC_ROOT,
  TREATER_SUFFIX,
} from '../../../../infra/aws/lib/names.ts'
import {
  athenaCatalogName,
  granterRoleArn,
  LakeId,
  readerRoleArn,
  runResultKey,
  TAG_GROUP_PREFIX,
  TAG_MANAGERS,
  TAG_READER,
  treaterRoleArn,
  treatSpecKey,
  workgroupName,
} from './aws-names.ts'
import { TEST_AWS_ACCOUNT } from './test-aws.ts'

const LAKE_TEMPLATE = new URL('../../../../infra/aws/lake.template.json', import.meta.url)
const LAKE = LakeId.parse('k3x9a0b1c2d3')

test('aws: o nome do papel que trata bate com a receita', () => {
  const template = JSON.parse(readFileSync(LAKE_TEMPLATE, 'utf8'))
  const roleName = { 'Fn::Join': ['', [BUCKET_PREFIX, { Ref: 'LakeId' }, TREATER_SUFFIX]] }
  assert.ok(
    Object.values<{ Properties: Record<string, unknown> }>(template.Resources).some(
      ({ Properties }) => isDeepStrictEqual(Properties.RoleName, roleName),
    ),
  )
  assert.equal(
    treaterRoleArn(TEST_AWS_ACCOUNT, LAKE),
    `arn:aws:iam::${TEST_AWS_ACCOUNT}:role/${BUCKET_PREFIX}${LAKE}${TREATER_SUFFIX}`,
  )
})

test('aws: o papel que concede e as chaves do leitor batem com os nomes da plataforma', () => {
  assert.equal(
    granterRoleArn(TEST_AWS_ACCOUNT, LAKE),
    `arn:aws:iam::${TEST_AWS_ACCOUNT}:role/${BUCKET_PREFIX}${LAKE}${GRANTER_SUFFIX}`,
  )
  assert.deepEqual(
    [TAG_READER, TAG_MANAGERS, TAG_GROUP_PREFIX],
    [PLATFORM_READER, PLATFORM_MANAGERS, PLATFORM_GROUP_PREFIX],
  )
})

test('aws: o papel que lê, o grupo de trabalho e o catálogo do Athena batem com a receita', () => {
  const template = JSON.parse(readFileSync(LAKE_TEMPLATE, 'utf8'))
  const roleName = { 'Fn::Join': ['', [BUCKET_PREFIX, { Ref: 'LakeId' }, READER_SUFFIX]] }
  assert.ok(
    Object.values<{ Properties: Record<string, unknown> }>(template.Resources).some(
      ({ Properties }) => isDeepStrictEqual(Properties.RoleName, roleName),
    ),
  )
  assert.equal(
    readerRoleArn(TEST_AWS_ACCOUNT, LAKE),
    `arn:aws:iam::${TEST_AWS_ACCOUNT}:role/${BUCKET_PREFIX}${LAKE}${READER_SUFFIX}`,
  )
  const workGroup = Object.values<{ Type: string; Properties: Record<string, unknown> }>(
    template.Resources,
  ).filter(({ Type }) => Type === 'AWS::Athena::WorkGroup')
  assert.ok(
    workGroup.some(({ Properties }) =>
      isDeepStrictEqual(Properties.Name, { 'Fn::Join': ['', [BUCKET_PREFIX, { Ref: 'LakeId' }]] }),
    ),
  )
  assert.equal(workgroupName(LAKE), `${BUCKET_PREFIX}${LAKE}`)
  assert.equal(athenaCatalogName(LAKE), `s3tablescatalog/${BUCKET_PREFIX}${LAKE}`)
})

test('aws: a especificação de uma rodada de tratamento fica na raiz que o Hub grava e o tratamento lê', () => {
  assert.equal(treatSpecKey('empresa', 'rodada', 2), `${TREAT_SPEC_ROOT}/empresa/rodada-2.json`)
})

test('aws: o resultado de uma rodada fica na pasta da empresa, onde o que escreve e o que trata gravam e o Hub lê', () => {
  assert.equal(runResultKey('empresa', 'rodada'), `empresa/${RUN_RESULT_ROOT}/rodada.json`)
})

test('aws: a receita da imagem tem as áreas do tratamento, e por isso trata (cartão F15)', () => {
  const template = JSON.parse(readFileSync(LAKE_TEMPLATE, 'utf8'))
  const areas = Object.values<{ Type: string; Properties: { Namespace?: string } }>(
    template.Resources,
  )
    .filter(({ Type }) => Type === 'AWS::S3Tables::Namespace')
    .map(({ Properties }) => Properties.Namespace)
  assert.ok(areas.includes('tratado') && areas.includes('negocio'), String(areas))
})
