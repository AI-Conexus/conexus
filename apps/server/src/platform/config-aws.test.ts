import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AwsEnvironment,
  awsConfigOf,
  readableWith,
  TemplateVersion,
  treatableWith,
} from './config-aws.ts'
import { TEST_AWS_ACCOUNT, TEST_AWS_REGION } from './test-aws.ts'
import { serveEnvironment, unreachableDatabaseUrl } from './test-database.ts'

function refusal(env: Record<string, string | undefined>, variable: string) {
  const read = AwsEnvironment.safeParse(env)
  assert.equal(read.success, false, variable)
  assert.deepEqual([...new Set(read.error?.issues.map((issue) => issue.path[0]))], [variable])
}

test('configuração: as saídas da plataforma da cópia entram na configuração, e uma errada derruba a subida', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  assert.deepEqual(awsConfigOf(AwsEnvironment.parse(env), env).copy, {
    clusterArn: `arn:aws:ecs:${TEST_AWS_REGION}:${TEST_AWS_ACCOUNT}:cluster/conexus-copia`,
    taskFamily: 'conexus-copia',
    subnets: ['subnet-0aaaaaaaaaaaaaaa1', 'subnet-0aaaaaaaaaaaaaaa2'],
    securityGroup: 'sg-0aaaaaaaaaaaaaaa1',
    queueUrl: `https://sqs.${TEST_AWS_REGION}.amazonaws.com/${TEST_AWS_ACCOUNT}/conexus-copia-fim`,
  })
  for (const [name, value] of [
    ['HUB_AWS_COPY_CLUSTER_ARN', 'conexus-copia'],
    ['HUB_AWS_COPY_SUBNETS', 'subnet-0aaaaaaaaaaaaaaa1,,'],
    ['HUB_AWS_COPY_SECURITY_GROUP', 'grupo'],
    ['HUB_AWS_COPY_QUEUE_URL', 'https://sqs.example.com'],
  ] as const) {
    refusal({ ...env, [name]: value }, name)
  }
})

/** #1673's recipe: the first with the swap's grants, before #1647 gave the Hub its grant option. */
const SWAP_RECIPE = TemplateVersion.parse(
  'e038502bf2db254cb3f8592fa341f5c9bbb05fa926e347fb54194a81877908ca',
)

test('F15: a receita da troca segue tratando, e nenhuma anterior a ela', () => {
  const current = TemplateVersion.parse('b'.repeat(64))
  assert.deepEqual([...treatableWith(current)], [current, SWAP_RECIPE])
  for (const earlier of [
    'a63dcd7263a23c9444ad0b07de74bf0655cf6c86da2789257b3140e33180393d',
    'f8562356aa6b8b99fc28be22dc1011873ee369f02861085dacf51a69c997f886',
  ]) {
    assert.equal(treatableWith(current).has(TemplateVersion.parse(earlier)), false)
  }
})

test('lê só a receita nova: o lago da receita da troca segue tratando, mas não é lido', () => {
  const current = TemplateVersion.parse('b'.repeat(64))
  assert.deepEqual([...readableWith(current)], [current])
  assert.equal(readableWith(current).has(SWAP_RECIPE), false)
})
