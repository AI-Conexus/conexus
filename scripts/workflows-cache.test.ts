// Defect: a job installs from one lockfile and keys its download cache on another, or on none.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = { uses?: string; run?: string; if?: string; with?: Record<string, unknown> }
type File = { jobs?: Record<string, { steps?: Step[] }>; runs?: { steps: Step[] } }

const FOLDER = resolve(import.meta.dirname, '../.github')

const setups = globSync(['workflows/*.yml', 'actions/*/action.yml'], { cwd: FOLDER }).flatMap(
  (file) => {
    const { jobs, runs }: File = parse(readFileSync(resolve(FOLDER, file), 'utf8'))
    const groups = runs
      ? [{ job: file, steps: runs.steps }]
      : Object.entries(jobs ?? {}).map(([name, job]) => ({
          job: `${file}:${name}`,
          steps: job.steps ?? [],
        }))
    return groups.flatMap(({ job, steps }) =>
      steps
        .filter((step) => step.uses?.startsWith('actions/setup-node@'))
        .map((step) => ({ job, step, steps })),
    )
  },
)

test('toda instalação guarda o cache de download sob o hash do lockfile que instala', () => {
  const cached = setups.filter(({ step }) => step.with?.cache !== undefined)
  assert.ok(cached.length >= 3, `${cached.length}`)
  for (const { job, step, steps } of cached) {
    assert.equal(step.with?.cache, 'pnpm', job)
    // site/ is outside the workspaces, with a lockfile of its own.
    const folder = job === 'workflows/ci.yml:site' ? 'site/' : ''
    assert.equal(step.with?.['cache-dependency-path'], `${folder}pnpm-lock.yaml`, job)
    const pnpm = steps.findIndex((each) => each.uses?.startsWith('pnpm/action-setup@'))
    assert.ok(pnpm >= 0 && pnpm < steps.indexOf(step), `${job}: pnpm/action-setup comes first`)
  }
})

test('o único setup-node sem cache que instala é o do caminho npm do voltar atrás', () => {
  const installing = setups.filter(({ step, steps }) => {
    if (step.with?.cache !== undefined) return false
    return steps.some((each) => /\bp?npm (ci|install)\b/.test(each.run ?? ''))
  })
  assert.deepEqual(
    installing.map(({ job }) => job),
    ['workflows/rollback.yml:edge'],
  )
  assert.match(installing[0]?.step.if ?? '', /hashFiles\('package-lock\.json'\) != ''/)
})
