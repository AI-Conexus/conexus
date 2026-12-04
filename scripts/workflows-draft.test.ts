// Defect: a draft pull request starts a job, or marking it ready starts no run of a required check.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Workflow = {
  on: { pull_request: { types: string[] } }
  jobs: Record<string, { name?: string; if?: string }>
}

function workflow(file: string): Workflow {
  return parse(readFileSync(resolve(import.meta.dirname, '../.github/workflows', file), 'utf8'))
}

test('um rascunho não inicia trabalho nenhum, e marcá-lo como pronto dispara a CI e o processo', () => {
  for (const file of ['ci.yml', 'processo.yml']) {
    const { on, jobs } = workflow(file)
    assert.ok(on.pull_request.types.includes('ready_for_review'), file)
    for (const [id, job] of Object.entries(jobs))
      assert.match(job.if ?? '', /github\.event\.pull_request\.draft == false/, `${file}: ${id}`)
  }
})
