// Defect: the generated page of the workspaces falls behind a package.json, or a workspace says
// nothing about itself.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { checkTree, OTHER, plant, removeChecked, stack } from './test-check-docs.ts'

after(removeChecked)

const GENERATOR = resolve(import.meta.dirname, 'knowledge-index.ts')
const INDEX = 'knowledge/llms.txt'

function generate(dir: string) {
  return spawnSync('node', [GENERATOR, dir], { encoding: 'utf8', timeout: 120_000 })
}

const PACKAGES_PAGE = 'docs/reference/packages.md'

/** A tree whose site publishes the packages page, generated and in the docs index. */
function packagesTree(): string {
  return plant({
    'package.json': '{}',
    'pnpm-workspace.yaml': 'packages:\n  - apps/*\n  - packages/*\nverifyDepsBeforeRun: false\n',
    'apps/server/package.json': JSON.stringify({ name: '@x/server', description: 'The server.' }),
    'packages/kit/package.json': JSON.stringify({
      name: '@x/kit',
      description: 'The kit | its doubles.',
      exports: { '.': './src/index.ts', './testing': './src/testing.ts' },
    }),
    'packages/kit/README.md': '# Kit\n',
    'site/published.json': '["docs/reference/{stack,packages}.md"]',
    'docs/reference/stack.md': `# Stack\n\n${stack(...OTHER)}`,
    'docs/index.md': '- [code](guides/code.md): rules.\n- [reference](reference/): reference.\n',
  })
}

test('a página de pacotes lista cada workspace com a descrição, os exports e o README', () => {
  const dir = packagesTree()
  const run = generate(dir)
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /^packages-page: 2 packages in docs\/reference\/packages\.md$/m)
  assert.deepEqual(
    readFileSync(join(dir, PACKAGES_PAGE), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('| `')),
    [
      '| `@x/server` | The server. | none |',
      '| `@x/kit` ([README](../../packages/kit/README.md)) | The kit \\| its doubles. | `@x/kit`, `@x/kit/testing` |',
    ],
  )
  assert.ok(
    readFileSync(join(dir, INDEX), 'utf8').includes('- [Packages](/docs/reference/packages.md)'),
  )
  const checked = checkTree(dir)
  assert.equal(checked.status, 0, checked.stderr)
})

test('a página de pacotes velha é recusada', () => {
  const dir = packagesTree()
  assert.equal(generate(dir).status, 0)
  writeFileSync(
    join(dir, 'packages/kit/package.json'),
    JSON.stringify({ name: '@x/kit', description: 'Another sentence.' }),
  )
  const run = checkTree(dir)
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, `packages-page-stale: ${PACKAGES_PAGE}: run pnpm run knowledge\n`)
  rmSync(join(dir, PACKAGES_PAGE))
  assert.match(checkTree(dir).stderr, /^packages-page-stale: /m)
})

test('um pacote sem `description` é recusado, pela checagem e pelo gerador', () => {
  const dir = packagesTree()
  assert.equal(generate(dir).status, 0)
  const before = readFileSync(join(dir, PACKAGES_PAGE), 'utf8')
  writeFileSync(join(dir, 'packages/kit/package.json'), JSON.stringify({ name: '@x/kit' }))
  const refusal = 'packages-description: packages/kit/package.json: has no one-line description\n'
  const generated = generate(dir)
  assert.equal(generated.status, 1)
  assert.equal(generated.stderr, refusal)
  assert.equal(readFileSync(join(dir, PACKAGES_PAGE), 'utf8'), before)
  const run = checkTree(dir)
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, refusal)
})
