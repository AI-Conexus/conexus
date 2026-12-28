import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'

const SCRIPT = resolve(import.meta.dirname, 'check-method-freeze.ts')
const WORD = '.agents/references/method.md'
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

function branch(changed: string[], base: string[] = []): string {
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

test('recusa mudança em guia sem a palavra do fundador em method.md', () => {
  const result = run(branch(['docs/rules/code.md']))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: docs\/rules\/code\.md/)
})

test('recusa mudança em skill sem a palavra do fundador', () => {
  const result = run(branch(['.agents/skills/conexus-build/SKILL.md']))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: /)
})

test('recusa mudança nas regras de .agents/references sem a palavra do fundador', () => {
  const result = run(branch(['.agents/references/brief.md']))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: \.agents\/references\/brief\.md/)
})

test('aceita guia com a palavra em method.md, mesmo com cartão em construção', () => {
  assert.equal(run(branch(['docs/rules/code.md', WORD])).status, 0)
})

test('aceita skill com a palavra e o script da checagem no mesmo pull request', () => {
  const dir = branch(['.agents/skills/conexus-build/SKILL.md', 'scripts/x.ts', WORD])
  assert.equal(run(dir).status, 0)
})

test('recusa guia ao lado de código de produto, mesmo com a palavra', () => {
  const result = run(branch(['docs/rules/code.md', 'apps/server/src/main.ts', WORD]))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-with-product: apps\/server\/src\/main\.ts/)
})

test('aceita skill com a palavra ao lado do AGENTS.md de um pacote, que é documento', () => {
  const dir = branch([
    '.agents/skills/conexus-qa/SKILL.md',
    'packages/app-sdk/AGENTS.md',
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

test('recusa guia que sai de docs/rules por renomeação sem a palavra', () => {
  const dir = branch([], ['docs/rules/security.md'])
  git(dir, 'mv', 'docs/rules/security.md', 'docs/security.md')
  git(dir, 'commit', '-q', '-m', 'move')
  const result = run(dir)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^method-change-without-word: docs\/rules\/security\.md/)
})
