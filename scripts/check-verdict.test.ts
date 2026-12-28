import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { LOW_WEB_FEATURES } from './check-verdict.ts'
import type { Fixture } from './github-lab.ts'
import { branch, runScript } from './github-lab.ts'

const SCRIPT = resolve(import.meta.dirname, 'check-verdict.ts')
const HEAD = 'a'.repeat(40)
const OLD = 'b'.repeat(40)
const full = branch(['apps/server/src/main.ts'])

function verdict(head: string, words = 'approve: it holds.'): string {
  return `Rodada 1 de 3. Reviewed: \`${head}\`.\nO que foi pedido: atendido.\n\n## Verdict\n${words}\n`
}

function run(comments: Fixture['comments'], dir = full, env: Record<string, string> = {}) {
  return runScript(
    SCRIPT,
    ['--base', 'main', '--root', dir],
    { comments, writers: ['reviewer'], head: HEAD },
    { HEAD_SHA: HEAD, PR: '7', ...env },
  )
}

test('recusa um pull request de risco cheio sem veredito', () => {
  const result = run([['reviewer', 'Looks good to me']])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /full risk and no verdict/)
})

test('aceita o veredito que aprova exatamente o head', () => {
  const result = run([['reviewer', verdict(HEAD)]])
  assert.equal(result.status, 0, result.stderr)
})

test('aceita a releitura que aprova numa linha Verdict, sem a seção', () => {
  const body = `Re-review. Delta \`bbb..aaa\`. Reviewed: \`${HEAD}\`.\n\n**Verdict: approve.**`
  assert.equal(run([['reviewer', body]]).status, 0)
})

test('recusa a aprovação de um head anterior, como depois de um rebase', () => {
  const result = run([['reviewer', verdict(OLD)]])
  assert.equal(result.status, 1)
  assert.match(result.stderr, new RegExp(`approves ${OLD}, not the head`))
})

test('o veredito mais novo vale: um pedido de mudança derruba a aprovação', () => {
  const result = run([
    ['reviewer', verdict(HEAD)],
    ['reviewer', verdict(HEAD, 'request changes: finding 1.')],
  ])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /does not approve/)
})

test('um comentário que só cita um commit não derruba a aprovação', () => {
  const result = run([
    ['reviewer', verdict(HEAD)],
    ['reviewer', `Reviewed: \`${OLD}\` again, for the log.`],
  ])
  assert.equal(result.status, 0, result.stderr)
})

test('recusa o veredito de quem não tem escrita no repositório', () => {
  const result = run([['passer-by', verdict(HEAD)]])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /no verdict/)
})

test('um veredito citado ou num bloco de código não aprova', () => {
  const quoted = verdict(HEAD).replace(/^/gm, '> ')
  const fenced = `\`\`\`markdown\n${verdict(HEAD)}\`\`\``
  assert.equal(run([['reviewer', quoted]]).status, 1)
  assert.equal(run([['reviewer', fenced]]).status, 1)
})

test('na fila de merge lê o head do pull request do grupo', () => {
  const env = { HEAD_SHA: '', PR: '', QUEUE_REF: `refs/heads/gh-readonly-queue/main/pr-7-${OLD}` }
  assert.equal(run([['reviewer', verdict(HEAD)]], full, env).status, 0)
  const refused = run([['reviewer', verdict(OLD)]], full, env)
  assert.equal(refused.status, 1)
  assert.ok(refused.calls.some((call) => call.includes('repos/acme/repo/pulls/7')))
})

test('risco baixo e a nota de release sozinha não pedem veredito nem chamam o GitHub', () => {
  for (const files of [
    ['apps/web/src/features/data/components/table.tsx', 'docs/roadmap.md', 'README.md'],
    ['releases/note.md'],
  ]) {
    const result = run([], branch(files))
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.calls, [])
  }
})

test('um arquivo fora da lista do L30 torna o pull request de risco cheio', () => {
  for (const file of [
    'docs/guides/code.md',
    'apps/web/src/routes/login.tsx',
    'apps/web/src/features/access/index.ts',
    'scripts/check-docs.ts',
  ]) {
    assert.equal(run([], branch(['README.md', file])).status, 1, file)
  }
})

test('a lista de features de risco cheio é a do L30', () => {
  const delivery = readFileSync(
    resolve(import.meta.dirname, '../.agents/references/delivery.md'),
    'utf8',
  )
  const listed = delivery.match(/src\/features\/\{([^}]+)\}/)?.[1]?.split(',')
  assert.deepEqual(listed, LOW_WEB_FEATURES)
})
