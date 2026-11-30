// Defect: a job installs from one lockfile and keys its download cache on another, or on none.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = { uses?: string; with?: Record<string, unknown> }

function read<T>(path: string): T {
  return parse(readFileSync(resolve(import.meta.dirname, '../.github', path), 'utf8'))
}

const ci = read<{ jobs: Record<string, { steps: Step[] }> }>('workflows/ci.yml')
const install = read<{ runs: { steps: Step[] } }>('actions/install/action.yml')

test('toda instalação do npm guarda o cache de download sob o hash do lockfile', () => {
  const setups = [
    ...install.runs.steps,
    ...Object.entries(ci.jobs).flatMap(([name, job]) => (name === 'processo' ? [] : job.steps)),
  ].filter((step) => step.uses?.startsWith('actions/setup-node@'))
  assert.ok(setups.length >= 2)
  for (const step of setups) {
    assert.equal(step.with?.cache, 'npm')
    // site/ is outside the workspaces, with a lockfile of its own.
    const folder = ci.jobs.site?.steps.includes(step) ? 'site/' : ''
    assert.equal(step.with?.['cache-dependency-path'], `${folder}package-lock.json`)
  }
})
