import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'

const SCRIPT = resolve(import.meta.dirname, 'check-method-freeze.ts')
const WORD = 'docs/approvals/metodo.md'
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function git(dir: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: dir,
    timeout: 120_000,
  })
}

function write(dir: string, path: string, content: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), content)
}

function branch(changed: string[], base: string[] = ['docs/steps/e01-x.md']): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-freeze-'))
  dirs.push(dir)
  git(dir, 'init', '-q', '-b', 'main')
  for (const path of ['README.md', WORD, ...base])
    write(dir, path, 'a file with enough lines\nto be\nthe same\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'base')
  git(dir, 'checkout', '-q', '-b', 'topic')
  if (changed.length === 0) return dir
  for (const path of changed) write(dir, path, 'changed\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'change')
  return dir
}

function run(dir: string) {
  return spawnSync('node', [SCRIPT, '--base', 'main', '--root', dir], {
    encoding: 'utf8',
    timeout: 120_000,
  })
}

test('recusa mudança em guia sem a palavra do fundador em metodo.md', () => {
  const result = run(branch(['docs/guides/code.md']))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: docs\/guides\/code\.md/)
})

test('recusa mudança em skill sem a palavra do fundador', () => {
  const result = run(branch(['.agents/skills/conexus-build/SKILL.md']))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: /)
})

test('aceita guia com a palavra em metodo.md, mesmo com cartão em construção', () => {
  assert.equal(run(branch(['docs/guides/code.md', WORD])).status, 0)
})

test('aceita skill com a palavra e o script da checagem no mesmo pull request', () => {
  const dir = branch(['.agents/skills/conexus-build/SKILL.md', 'scripts/x.ts', WORD])
  assert.equal(run(dir).status, 0)
})

test('recusa guia ao lado de código de produto, mesmo com a palavra', () => {
  const result = run(branch(['docs/guides/code.md', 'apps/server/src/main.ts', WORD]))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-with-product: apps\/server\/src\/main\.ts/)
})

test('aceita skill com a palavra ao lado do AGENTS.md de um pacote, que é documento', () => {
  const dir = branch([
    '.agents/skills/conexus-qa/SKILL.md',
    'packages/app/AGENTS.md',
    'apps/web/AGENTS.md',
    WORD,
  ])
  assert.equal(run(dir).status, 0)
})

test('recusa skill ao lado de um arquivo do trilho de desenho', () => {
  const result = run(branch(['.agents/skills/conexus-qa/SKILL.md', 'DESIGN.md', WORD]))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-with-product: DESIGN\.md/)
})

test('aceita mudança fora de skills e guias', () => {
  assert.equal(run(branch(['docs/architecture.md', 'apps/server/src/main.ts'])).status, 0)
})

test('o fechamento, que apaga o cartão, muda o método ao lado do código', () => {
  const dir = branch([])
  git(dir, 'rm', '-q', 'docs/steps/e01-x.md')
  write(dir, 'docs/guides/code.md', 'learned rule\n')
  write(dir, 'apps/server/src/main.ts', 'fix\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'closing')
  assert.equal(run(dir).status, 0)
})

test('apagar a página de um trilho não é fechamento', () => {
  const dir = branch([], ['docs/steps/trilhas/dados.md'])
  git(dir, 'rm', '-q', 'docs/steps/trilhas/dados.md')
  write(dir, 'docs/guides/code.md', 'rule\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'not a closing')
  assert.equal(run(dir).status, 1)
})

test('recusa guia que sai de docs/guides por renomeação sem a palavra', () => {
  const dir = branch([], ['docs/guides/security.md'])
  git(dir, 'mv', 'docs/guides/security.md', 'docs/security.md')
  git(dir, 'commit', '-q', '-m', 'move')
  const result = run(dir)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: docs\/guides\/security\.md/)
})
