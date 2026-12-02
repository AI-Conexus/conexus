import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import { z } from 'zod'

const FOLDER = resolve(import.meta.dirname, '../.github/workflows')

// The workflow's own expression, as GitHub reads it.
const ENVIRONMENT = ['${{', "inputs.environment || 'production'", '}}'].join(' ')

const Inputs = z.object({ environment: z.record(z.string(), z.unknown()) })
const AwsPlatform = z.object({
  on: z.object({
    workflow_call: z.object({ inputs: Inputs }),
    workflow_dispatch: z.object({ inputs: Inputs }),
  }),
  concurrency: z.record(z.string(), z.unknown()),
  jobs: z.object({ platform: z.object({ environment: z.string() }) }),
})
const Publish = z.object({ jobs: z.object({ 'aws-platform': z.record(z.string(), z.unknown()) }) })

function workflow<Schema extends z.ZodType>(name: string, schema: Schema): z.infer<Schema> {
  return schema.parse(parse(readFileSync(resolve(FOLDER, name), 'utf8')))
}

const awsPlatform = workflow('aws-platform.yml', AwsPlatform)

test('a plataforma da AWS roda no ambiente da entrada, e à mão só em production ou teste', () => {
  assert.deepEqual(awsPlatform.on.workflow_call.inputs.environment, {
    type: 'string',
    default: 'production',
  })
  assert.deepEqual(awsPlatform.on.workflow_dispatch.inputs.environment, {
    type: 'choice',
    options: ['production', 'teste'],
    default: 'production',
  })
  assert.equal(awsPlatform.jobs.platform.environment, ENVIRONMENT)
  assert.deepEqual(awsPlatform.concurrency, {
    group: `aws-platform-${ENVIRONMENT}`,
    'cancel-in-progress': false,
  })
})

test('a Publish chama a plataforma da AWS sem entrada, e ela cai em production', () => {
  assert.equal(workflow('publish.yml', Publish).jobs['aws-platform'].with, undefined)
})
