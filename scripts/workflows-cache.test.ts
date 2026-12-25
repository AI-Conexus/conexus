// Defect: a job installs pnpm before there is an npm to install it with, or installs from one
// lockfile and keys its download cache on another, or on none.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = { uses?: string; run?: string; if?: string; with?: Record<string, unknown> }
type File = { jobs?: Record<string, { steps?: Step[] }>; runs?: { steps: Step[] } }

const FOLDER = resolve(import.meta.dirname, '../.github')

const groups = globSync(['workflows/*.yml', 'actions/*/action.yml'], { cwd: FOLDER }).flatMap(
  (file) => {
    const { jobs, runs }: File = parse(readFileSync(resolve(FOLDER, file), 'utf8'))
    return runs
      ? [{ job: file, steps: runs.steps }]
      : Object.entries(jobs ?? {}).map(([name, job]) => ({
          job: `${file}:${name}`,
          steps: job.steps ?? [],
        }))
  },
)

function uses(action: string) {
  return function matches(step: Step): boolean {
    return step.uses?.startsWith(`${action}@`) === true
  }
}

// pnpm/action-setup installs pnpm with the npm of the PATH, which a self-hosted runner only has
// after setup-node.
test('o pnpm entra depois do Node, em todo workflow e ação', () => {
  const installers = groups.filter(({ steps }) => steps.some(uses('pnpm/action-setup')))
  assert.ok(installers.length >= 3, `${installers.length}`)
  for (const { job, steps } of installers) {
    for (const [at, step] of steps.entries()) {
      if (!uses('pnpm/action-setup')(step)) continue
      const node = steps.slice(0, at).find(uses('actions/setup-node'))
      assert.ok(node, `${job}: actions/setup-node comes first`)
      assert.equal(node.if, step.if, job)
    }
  }
})

test('toda instalação guarda o cache de download sob o hash do lockfile que instala', () => {
  for (const { job, steps } of groups) {
    for (const step of steps.filter(uses('actions/setup-node'))) {
      assert.equal(step.with?.cache, undefined, job)
    }
    // ci.yml's scope job takes pnpm to read the workspace graph, installs nothing and has no store.
    if (!steps.some((step) => /\bpnpm\b.*\binstall\b/.test(step.run ?? ''))) continue
    for (const step of steps.filter(uses('pnpm/action-setup'))) {
      assert.equal(step.with?.cache, true, job)
      // site/ is outside the workspaces, with a lockfile of its own.
      const folder = job === 'workflows/ci.yml:site' ? 'site/' : ''
      assert.equal(step.with?.cache_dependency_path, `${folder}pnpm-lock.yaml`, job)
    }
  }
})

test('a única instalação sem o pnpm é a do caminho npm do voltar atrás', () => {
  const bare = groups.flatMap(({ job, steps }) =>
    steps.some(uses('pnpm/action-setup'))
      ? []
      : steps
          .filter((step) => /\bp?npm (ci|install)\b/.test(step.run ?? ''))
          .map((step) => ({ job, step })),
  )
  assert.deepEqual(
    bare.map(({ job }) => job),
    ['workflows/rollback.yml:edge'],
  )
  assert.match(bare[0]?.step.if ?? '', /hashFiles\('package-lock\.json'\) != ''/)
})
