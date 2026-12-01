import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = { run?: string; if?: string; env?: Record<string, string> }
type Workflow = {
  on: Record<string, unknown>
  jobs: Record<string, { permissions?: Record<string, string>; steps: Step[] }>
}

function workflow(name: string): Workflow {
  return parse(readFileSync(resolve(import.meta.dirname, '../.github/workflows', name), 'utf8'))
}

const ci = workflow('ci.yml')

test('a fila de merge roda os dois checks exigidos, e o processo lê o pull request do nome do ramo da fila', () => {
  const processo = workflow('processo.yml')
  for (const name of [ci, processo])
    assert.deepEqual(name.on.merge_group, { types: ['checks_requested'] })
  const steps = processo.jobs.processo?.steps ?? []
  const queued = steps.find(
    (step) =>
      step.if === "github.event_name == 'merge_group'" && /npm run approval\b/.test(step.run ?? ''),
  )
  assert.match(queued?.run ?? '', /pr-\(\[0-9\]\+\)/)
  assert.equal(queued?.env?.BASE, ['${{', 'github.event.merge_group.base_sha', '}}'].join(' '))
  assert.equal(processo.jobs.processo?.permissions?.['pull-requests'], 'read')
  const freeze = steps.filter((step) => /npm run method-freeze\b/.test(step.run ?? ''))
  assert.deepEqual(
    freeze.map((step) => step.if),
    ["github.event_name == 'pull_request'", "github.event_name == 'merge_group'"],
  )
})
