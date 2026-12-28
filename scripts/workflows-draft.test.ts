// Defect: a draft pull request starts a job, marking it ready starts no run of a required check, or
// the merge queue waits for a required check that never runs or that compares against no base.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Workflow = {
  on: { pull_request: { types: string[] }; merge_group?: { types: string[] } }
  jobs: Record<string, { if?: string }>
}

function text(file: string): string {
  return readFileSync(resolve(import.meta.dirname, '../.github/workflows', file), 'utf8')
}

function workflow(file: string): Workflow {
  return parse(text(file))
}

test('um rascunho não inicia trabalho nenhum, e marcá-lo como pronto dispara a CI e o processo', () => {
  for (const file of ['ci.yml', 'processo.yml']) {
    const { on, jobs } = workflow(file)
    assert.ok(on.pull_request.types.includes('ready_for_review'), file)
    for (const [id, job] of Object.entries(jobs))
      assert.match(job.if ?? '', /github\.event\.pull_request\.draft == false/, `${file}: ${id}`)
  }
})

// `github.base_ref` is empty in a `merge_group` run, so only the expression that falls back from the
// merge group's base may read it.
test('a fila de merge dispara a CI e o processo, que comparam com a base do grupo', () => {
  const base = "github.event.merge_group.base_sha || format('origin/{0}', github.base_ref)"
  // ci.yml's callers have no base to compare with, and `full` puts HEAD before the fallback.
  const bases = { 'ci.yml': `inputs.full && 'HEAD' || ${base}`, 'processo.yml': base }
  for (const [file, expected] of Object.entries(bases)) {
    assert.deepEqual(workflow(file).on.merge_group, { types: ['checks_requested'] }, file)
    const reads = text(file)
      .split('\n')
      .filter((line) => /\$\{\{.*github\.base_ref/.test(line))
    assert.deepEqual(
      [...new Set(reads.map((line) => line.trim()))],
      [['BASE: ${{', expected, '}}'].join(' ')],
      file,
    )
  }
})
