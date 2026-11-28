import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'

const SCRIPT = resolve(import.meta.dirname, 'check-suppressions.ts')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function suppression(kind: string, cause: string): string {
  return ['//', kind, cause].filter(Boolean).join(' ')
}

function check(files: Record<string, string>, git = false) {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-suppressions-'))
  dirs.push(dir)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  if (git) spawnSync('git', ['init', '-q', dir])
  return spawnSync('node', [SCRIPT, dir], { encoding: 'utf8', timeout: 120_000 })
}

test('aceita a supressão com causa', () => {
  const line = suppression('biome-ignore lint/suspicious/noExplicitAny:', 'the vendor type is any')
  const run = check({ 'a.ts': `${line}\nexport const a = 1\n` })
  assert.equal(run.status, 0, run.stderr)
})

test('recusa supressão sem causa', () => {
  const line = suppression('biome-ignore lint/suspicious/noExplicitAny', '')
  const run = check({ 'a.ts': `${line}\nexport const a = 1\n` })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^suppression-without-cause: a\.ts:1$/m)
})

test('aceita o oxlint-disable com causa e recusa o que não tem causa depois de --', () => {
  const rule = 'shadcn/no-unknown-classes'
  const bare = suppression('oxlint-disable-next-line', rule)
  const caused = suppression(
    'oxlint-disable-next-line',
    `${rule} -- the class is injected at runtime`,
  )
  assert.equal(check({ 'a.tsx': `${caused}\nexport const a = 1\n` }).status, 0)
  const run = check({ 'a.tsx': `${bare}\nexport const a = 1\n` })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^suppression-without-cause: a\.tsx:1$/m)
})

test('recusa @ts-expect-error sem causa', () => {
  const run = check({
    'a.ts': `${suppression('@ts-expect-error', '')}\nexport const a: number = ''\n`,
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^suppression-without-cause: a\.ts:1$/m)
})

test('recusa supressão de JSX sem causa', () => {
  const run = check({ 'a.tsx': '{/* biome-ignore lint/a11y/noAutofocus */}\n' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^suppression-without-cause: a\.tsx:1$/m)
})

test('aceita a supressão de um workflow com causa e recusa a que não tem causa', () => {
  const file = '.github/workflows/a.yml'
  const withCause = '- run: x # zizmor: ignore[github-env] the value is not from the event\n'
  assert.equal(check({ [file]: withCause }).status, 0)
  const bare = check({ [file]: '- run: x # zizmor: ignore[github-env]\n' })
  assert.match(bare.stderr, /^suppression-without-cause: \.github\/workflows\/a\.yml:1$/m)
})

test('aceita o ignore da configuração do zizmor com causa e recusa o que não tem comentário de causa', () => {
  const file = '.github/zizmor.yml'
  function body(comment: string): string {
    return `rules:\n  self-repository:\n${comment}    ignore:\n      - ci.yml\n`
  }
  assert.equal(check({ [file]: body('    # why\n') }).status, 0)
  assert.match(
    check({ [file]: body('') }).stderr,
    /^suppression-without-cause: \.github\/zizmor\.yml:3$/m,
  )
})

test('num repositório lê o que o git traz e recusa nele, e deixa de fora a pasta ignorada', () => {
  const line = suppression('biome-ignore lint/suspicious/noExplicitAny:', 'the vendor type is any')
  const bare = suppression('biome-ignore lint/suspicious/noExplicitAny', '')
  const run = check(
    {
      '.gitignore': '.lab/\n',
      '.lab/a.ts': `${line}\n`,
      'b.ts': `${bare}\nexport const b = 1\n`,
    },
    true,
  )
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^suppression-without-cause: b\.ts:1$/m)
  assert.doesNotMatch(run.stderr, /\.lab/)
})
