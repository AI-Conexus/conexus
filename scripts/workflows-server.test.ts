// Defect: a job on the server's runner deploys to an installation other than the one it names.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = { run?: string; env?: Record<string, string> }
type Job = { environment?: string; steps?: Step[] }
type Workflow = { jobs: Record<string, Job> }

const FOLDER = resolve(import.meta.dirname, '../.github/workflows')

function workflow(name: string): Workflow {
  return parse(readFileSync(resolve(FOLDER, name), 'utf8'))
}

test('todo passo que chama deploy.sh na produção leva CONEXUS_ENV production', () => {
  const calls = readdirSync(FOLDER).flatMap((name) =>
    Object.values(workflow(name).jobs)
      .filter((job) => job.environment === 'production')
      .flatMap((job) => job.steps ?? [])
      .filter((step) => step.run?.includes('infra/deploy.sh'))
      .map((step) => [name, step.env?.CONEXUS_ENV]),
  )
  assert.deepEqual(calls, [
    ['publish.yml', 'production'],
    ['restart.yml', 'production'],
    ['rollback.yml', 'production'],
  ])
})
