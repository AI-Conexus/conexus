// The part of the knowledge checks that reads a diff: which pages cover a changed file, and the
// warning on one the diff leaves as it was.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { checkTree, OTHER, plant, removeChecked, STACK_TREE, stack } from './test-check-docs.ts'

after(removeChecked)

const GENERATOR = resolve(import.meta.dirname, 'knowledge-index.ts')
const PAGE = 'docs/explanation/data/lake.md'
const CODE = 'apps/server/src/modules/lakehouse/provisioning/'

function page(body = '# Lake\n'): string {
  const fields = [
    'title: Lake',
    'description: The lake on AWS.',
    'packages: ["@conexus/c"]',
    `code: [${CODE}]`,
  ]
  return ['---', ...fields, '---', '', body].join('\n')
}

const TREE: Record<string, string> = {
  ...STACK_TREE,
  'docs/reference/stack.md': stack('fastify', 'yaml', ...OTHER),
  'apps/c/package.json': JSON.stringify({ name: '@conexus/c' }),
  [`${CODE}index.ts`]: '',
  [PAGE]: page(),
  'site/published.json': '[]',
}

function git(dir: string, ...args: string[]) {
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    stdio: 'ignore',
    timeout: 30_000,
  })
}

function committed(): string {
  const dir = plant(TREE)
  execFileSync('node', [GENERATOR, dir], { stdio: 'ignore', timeout: 120_000 })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'base')
  git(dir, 'tag', 'base')
  return dir
}

const COVERS = `pages covering changed files: ${PAGE} (${CODE})`

test('com --base, nomeia a página que cobre um arquivo mudado e não reprova', () => {
  const dir = committed()
  writeFileSync(join(dir, CODE, 'index.ts'), 'changed\n')
  writeFileSync(join(dir, CODE, 'other.ts'), 'new\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'change')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(
    run.stdout.split('\n').filter((line) => line.startsWith('pages covering')),
    [COVERS],
  )
})

test('com --base, um arquivo que sai da pasta coberta conta pelo caminho de onde saiu', () => {
  const dir = committed()
  writeFileSync(join(dir, CODE, 'kept.ts'), '')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'kept')
  git(dir, 'tag', '-f', 'base')
  git(dir, 'mv', `${CODE}index.ts`, 'apps/server/moved.ts')
  git(dir, 'commit', '-qm', 'move')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  assert.ok(run.stdout.split('\n').includes(COVERS), run.stdout)
})

test('com --base, um diff fora das pastas cobertas não nomeia página', () => {
  const dir = committed()
  writeFileSync(join(dir, 'AGENTS.md'), '# Instructions\n\nChanged.\n')
  git(dir, 'commit', '-qam', 'docs')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  assert.doesNotMatch(run.stdout, /pages covering/)
})

test('com --base que o git não conhece, diz numa linha e não reprova', () => {
  const run = checkTree(committed(), '--base', 'nao-existe')
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stderr, '')
  assert.ok(
    run.stdout
      .split('\n')
      .includes('pages covering changed files: not listed, git cannot diff nao-existe...HEAD'),
    run.stdout,
  )
})

/** Commits the files over the base tree and returns the warning lines of a check against it. */
function warningsAfter(changes: Record<string, string>): string[] {
  const dir = committed()
  for (const [path, content] of Object.entries(changes)) writeFileSync(join(dir, path), content)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'change')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.split('\n').filter((line) => line.startsWith('::'))
}

function warning(files: string): string {
  return `::warning file=${PAGE}::O diff muda arquivos do code desta página, e ela não muda: ${files}. Atualize a página neste pull request ou no próximo (delivery L21).`
}

test('com --base, tocar o code sem mudar a página avisa uma vez, com cada arquivo da pasta e nenhum de fora', () => {
  assert.deepEqual(
    warningsAfter({
      [`${CODE}index.ts`]: 'changed\n',
      [`${CODE}other.ts`]: 'new\n',
      'apps/c/outside.ts': 'new\n',
    }),
    [warning(`${CODE}index.ts, ${CODE}other.ts`)],
  )
})

test('com --base, tocar o code e mudar a página no mesmo diff não avisa', () => {
  assert.deepEqual(
    warningsAfter({ [`${CODE}index.ts`]: 'changed\n', [PAGE]: page('# Lake, changed\n') }),
    [],
  )
})

test('com --base, mudar só o que a página não cobre não avisa', () => {
  assert.deepEqual(warningsAfter({ 'apps/c/outside.ts': 'new\n' }), [])
})

test('com --base, o nome de um arquivo não abre outro comando do GitHub Actions', () => {
  assert.deepEqual(warningsAfter({ [`${CODE}a%\r\n::error::x.ts`]: '' }), [
    warning(`${CODE}a%25%0D%0A::error::x.ts`),
  ])
})
