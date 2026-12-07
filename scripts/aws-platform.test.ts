import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import { z } from 'zod'
import { COPY_REPOSITORY } from '../infra/aws/lib/names.ts'

const Step = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  uses: z.string().optional(),
  run: z.string().optional(),
  with: z.record(z.string(), z.unknown()).optional(),
  env: z.record(z.string(), z.string()).optional(),
})
const Job = z.object({
  'runs-on': z.unknown().optional(),
  environment: z.string().optional(),
  permissions: z.record(z.string(), z.string()).optional(),
  uses: z.string().optional(),
  with: z.record(z.string(), z.unknown()).optional(),
  secrets: z.record(z.string(), z.string()).optional(),
  steps: z.array(Step).default([]),
})
const Workflow = z.object({
  on: z.record(z.string(), z.unknown()),
  concurrency: z.unknown().optional(),
  jobs: z.record(z.string(), Job),
})

function text(name: string): string {
  return readFileSync(resolve(import.meta.dirname, '../.github/workflows', name), 'utf8')
}

const awsPlatform = Workflow.parse(parse(text('aws-platform.yml')))
const publish = Workflow.parse(parse(text('publish.yml')))

// The workflow's own expression, as GitHub reads it.
const ENVIRONMENT = ['${{', 'inputs.environment', '}}'].join(' ')

test('a plataforma da AWS entra pelo OIDC do ambiente da entrada, sem chave guardada, e não reescreve uma receita', () => {
  const platform = awsPlatform.jobs.platform
  assert.equal(platform?.['runs-on'], 'ubuntu-24.04')
  assert.equal(platform?.environment, ENVIRONMENT)
  assert.deepEqual(platform?.permissions, { contents: 'read', 'id-token': 'write' })
  assert.deepEqual(publish.jobs['aws-platform']?.permissions, platform?.permissions)
  const enter = platform?.steps.find((step) =>
    step.uses?.startsWith('aws-actions/configure-aws-credentials@'),
  )
  assert.equal(enter?.with?.['role-to-assume'], ['${{', 'vars.AWS_ROLE_ARN', '}}'].join(' '))
  const deploy = platform?.steps.find((step) => step.run?.includes('cdk deploy PlatformStack'))
  assert.match(deploy?.run ?? '', /--outputs-file "\$RUNNER_TEMP\/platform\.json"/)
  const put = platform?.steps.find((step) => step.run?.includes('aws s3api put-object'))
  for (const output of ['TemplatesBucket', 'TemplatesPrefix']) {
    assert.match(put?.run ?? '', new RegExp(`first\\(\\.\\[\\]\\)\\.${output}`))
  }
  // No stored key; the bucket and the folder come from the platform's outputs (names.ts owns them).
  assert.doesNotMatch(text('aws-platform.yml'), /aws-access-key-id|conexus-receitas|lago\//)
  assert.match(put?.run ?? '', /--key "\$prefix\$version\.json"[\s\S]*--if-none-match '\*'/)
})

test('o ambiente é production quando a Publish chama sem entrada, e à mão só production ou teste', () => {
  assert.deepEqual(awsPlatform.on, {
    workflow_call: {
      inputs: { environment: { type: 'string', default: 'production' } },
      secrets: { AWS_ALARM_EMAIL: { required: false }, HUB_SOURCE_IP: { required: false } },
    },
    workflow_dispatch: {
      inputs: {
        environment: { type: 'choice', options: ['production', 'teste'], default: 'production' },
      },
    },
  })
  assert.deepEqual(awsPlatform.concurrency, {
    group: `aws-platform-${ENVIRONMENT}`,
    'cancel-in-progress': false,
  })
  assert.equal(publish.jobs['aws-platform']?.with, undefined)
})

test('a imagem responde antes de sair', () => {
  const script =
    awsPlatform.jobs.platform?.steps.find((step) => step.id === 'copy-image')?.run ?? ''
  const order = [
    'docker build --platform linux/amd64 --file apps/extraction/Dockerfile',
    'docker run --rm --entrypoint tap-conexus "$image" --about',
    'docker run --rm --entrypoint meltano "$image" --version',
    'docker push "$image"',
  ].map((line) => script.indexOf(line))
  assert.ok(order[0] !== undefined && order[0] >= 0, String(order))
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b),
  )
})

test('a imagem da cópia antes da plataforma', () => {
  const steps = awsPlatform.jobs.platform?.steps ?? []
  const image = steps.findIndex((step) => step.id === 'copy-image')
  const platform = steps.findIndex((step) => step.run?.includes('cdk deploy PlatformStack'))
  assert.ok(image >= 0 && image < platform)
  assert.equal(steps[image]?.env?.REPOSITORY, COPY_REPOSITORY)
  assert.equal(
    steps[platform]?.env?.COPY_IMAGE_DIGEST,
    ['${{', 'steps.copy-image.outputs.digest', '}}'].join(' '),
  )
  assert.match(steps[platform]?.run ?? '', /--parameters "CopyImageDigest=\$COPY_IMAGE_DIGEST"/)
})

/** The parameters the platform step hands to cdk, with a pnpm that only writes down what it got. */
function cdkParameters(env: Record<string, string>): string[] {
  const step = awsPlatform.jobs.platform?.steps.find((s) => s.run?.includes('cdk deploy'))
  const folder = mkdtempSync(join(tmpdir(), 'aws-platform-'))
  try {
    const pnpm = join(folder, 'pnpm')
    writeFileSync(pnpm, '#!/bin/sh\nprintf "%s\\n" "$@"\n')
    chmodSync(pnpm, 0o755)
    // GitHub's own flags for a `run` with no shell named.
    const out = execFileSync('bash', ['-e', '-c', step?.run ?? 'exit 1'], {
      encoding: 'utf8',
      env: { PATH: `${folder}${delimiter}${process.env.PATH}`, RUNNER_TEMP: folder, ...env },
    })
    const args = out.split('\n')
    return args.filter((_, i) => args[i - 1] === '--parameters')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

// The founder's ask: "Hide the e-mail and the server address first, for teste and for production's
// next runs too." The repository is public, and so is a run's log.
test('o e-mail do alarme e o endereço do servidor vêm de segredos, que a Publish passa pelo nome', () => {
  const env = awsPlatform.jobs.platform?.steps.find((s) => s.run?.includes('cdk deploy'))?.env
  const secret = (name: string) => ['${{', `secrets.${name}`, '}}'].join(' ')
  assert.equal(env?.ALARM_EMAIL, secret('AWS_ALARM_EMAIL'))
  assert.equal(env?.HUB_SOURCE_IP, secret('HUB_SOURCE_IP'))
  assert.deepEqual(publish.jobs['aws-platform']?.secrets, {
    AWS_ALARM_EMAIL: secret('AWS_ALARM_EMAIL'),
    HUB_SOURCE_IP: secret('HUB_SOURCE_IP'),
  })
  assert.doesNotMatch(text('aws-platform.yml'), /vars\.(AWS_ALARM_EMAIL|HUB_SOURCE_IP)/)
})

test('um segredo ausente fica fora do cdk, que mantém o valor da pilha, em vez de ir vazio', () => {
  const given = { BUDGET_USD: '10', COPY_IMAGE_DIGEST: 'sha256:ab' }
  assert.deepEqual(
    cdkParameters({
      ...given,
      ALARM_EMAIL: 'alarme@example.com',
      HUB_SOURCE_IP: '203.0.113.7/32',
    }),
    [
      'BudgetUsd=10',
      'AlarmEmail=alarme@example.com',
      'HubSourceIp=203.0.113.7/32',
      'CopyImageDigest=sha256:ab',
    ],
  )
  assert.deepEqual(cdkParameters({ ...given, ALARM_EMAIL: '', HUB_SOURCE_IP: '' }), [
    'BudgetUsd=10',
    'CopyImageDigest=sha256:ab',
  ])
})
