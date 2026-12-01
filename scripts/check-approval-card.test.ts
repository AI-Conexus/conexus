import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'

const SCRIPT = resolve(import.meta.dirname, 'check-approval.ts')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 120_000,
  }).trim()
}

function write(dir: string, path: string, content: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), content)
}

function commit(dir: string, message: string) {
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', message)
}

function approval(sha: string): string {
  return `Cartão da etapa 1 aprovado em 2026-10-13 (commit ${sha}): "Aprovo"\n`
}

function repository(): { dir: string; card: string } {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-approval-'))
  dirs.push(dir)
  git(dir, 'init', '-q', '-b', 'main')
  write(dir, 'docs/steps/e01-x.md', 'card\n')
  write(dir, 'docs/approvals/README.md', 'ledger\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'card')
  return { dir, card: git(dir, 'rev-parse', 'HEAD') }
}

// The pull request names its card in its body, `Cartão: docs/steps/<x>.md` (delivery L6).
const RULE = 'A linha `Cartão: docs/steps/<x>.md` do corpo do PR.\n'

function runBody(dir: string, body: string | undefined, ...args: string[]) {
  const env = { ...process.env }
  delete env.PR_BODY
  if (body !== undefined) env.PR_BODY = body
  return spawnSync('node', [SCRIPT, dir, '--base', 'main', ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    env,
  })
}

function approvedOnMain(guide = ''): string {
  const { dir, card } = repository()
  write(dir, 'docs/approvals/e01-x.md', approval(card))
  write(dir, 'docs/guides/delivery.md', guide)
  commit(dir, 'approval')
  return dir
}

function codeOnTopic(dir: string) {
  git(dir, 'checkout', '-q', '-b', 'topic')
  write(dir, 'apps/server/src/main.ts', 'export {}\n')
  commit(dir, 'code')
}

test('o cartão aprovado de outra etapa não aprova este', () => {
  const dir = approvedOnMain()
  codeOnTopic(dir)
  assert.equal(runBody(dir, 'Cartão: docs/steps/e01-x.md\n').status, 0)
  const result = runBody(dir, 'Cartão: docs/steps/e02-b.md\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^card-not-in-construction: docs\/steps\/e02-b\.md/)
})

test('o cartão nomeado sem aprovação é recusado, ao lado de outro aprovado', () => {
  const dir = approvedOnMain()
  write(dir, 'docs/steps/e02-b.md', 'second\n')
  commit(dir, 'second card')
  codeOnTopic(dir)
  const result = runBody(dir, 'Cartão: docs/steps/e02-b.md\r\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^approval-missing: .*e02-b\.md/)
})

test('o cartão nomeado passa sozinho, ao lado de outro sem aprovação', () => {
  const dir = approvedOnMain()
  write(dir, 'docs/steps/e02-b.md', 'second\n')
  commit(dir, 'second card')
  codeOnTopic(dir)
  const result = runBody(dir, 'Cartão: docs/steps/e01-x.md\n')
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout, /e02-b/)
})

test('código sem a linha Cartão é recusado quando o guia a exige, e só avisa antes', () => {
  const required = approvedOnMain(RULE)
  codeOnTopic(required)
  const refused = runBody(required, 'sem a linha\n')
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /^card-not-named: /)
  const waiting = approvedOnMain()
  codeOnTopic(waiting)
  const result = runBody(waiting, 'sem a linha\n')
  assert.equal(result.status, 0)
  assert.match(result.stdout, /aviso, check-approval: .*não tem a linha "Cartão:"/)
})

test('uma linha Cartão malformada é recusada, mesmo antes de o guia a exigir', () => {
  const dir = approvedOnMain()
  codeOnTopic(dir)
  for (const line of [
    'Cartão: e01-x',
    'Cartão: nenhum',
    'Cartão: nenhum (porque sim)',
    'Cartão: nenhum (L4 x)',
    'Cartão: nenhum (L4 https://github.com/o/r/issues/1)',
  ]) {
    const result = runBody(dir, line)
    assert.equal(result.status, 1, line)
    assert.match(result.stderr, /^card-line-malformed: /)
  }
})

test('a linha nenhum com motivo passa e avisa em destaque', () => {
  const dir = approvedOnMain(RULE)
  codeOnTopic(dir)
  for (const reason of [
    'L4 https://github.com/developmentconexus-ops/conexus/issues/1617',
    'AGENTS.md',
  ]) {
    const result = runBody(dir, `Cartão: nenhum (${reason})\n`)
    assert.equal(result.status, 0)
    assert.match(result.stdout, new RegExp(`^SEM CARTÃO: ${reason.replaceAll('.', '\\.')}$`, 'm'))
  }
})

test('sem PR_BODY avisa e confere como antes, pelos cartões do trilho', () => {
  const dir = approvedOnMain(RULE)
  codeOnTopic(dir)
  const result = runBody(dir, undefined)
  assert.equal(result.status, 0)
  assert.match(result.stdout, /aviso, check-approval: sem corpo de PR/)
  git(dir, 'rm', '-q', 'docs/approvals/e01-x.md')
  git(dir, 'commit', '-qm', 'drop approval')
  assert.equal(runBody(dir, undefined).status, 1)
})

test('sem a linha Cartão, código fora das pastas de um trilho confere os cartões de todos', () => {
  const dir = approvedOnMain()
  write(dir, 'docs/steps/e01-x.md', 'card\n\nTrilho: agentes e apps. Mudou depois da aprovação.\n')
  commit(dir, 'card changed after approval')
  codeOnTopic(dir)
  const result = runBody(dir, 'sem a linha\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^card-changed-after-approval: docs\/steps\/e01-x\.md/)
})

test('só o código pede a linha: um pull request de documentos não a pede', () => {
  const dir = approvedOnMain(RULE)
  git(dir, 'checkout', '-q', '-b', 'topic')
  write(dir, 'docs/more.md', 'x\n')
  commit(dir, 'docs')
  assert.equal(runBody(dir, 'sem a linha\n').status, 0)
})

function closing(modifyFirst: boolean): string {
  const dir = approvedOnMain(RULE)
  git(dir, 'checkout', '-q', '-b', 'topic')
  if (modifyFirst) {
    write(dir, 'docs/steps/e01-x.md', 'card changed\n')
    commit(dir, 'change the card')
  }
  git(dir, 'rm', '-q', 'docs/steps/e01-x.md')
  write(dir, 'apps/server/src/main.ts', 'export {}\n')
  commit(dir, 'closing')
  return dir
}

test('o pull request de fechamento apaga o cartão e passa', () => {
  const result = runBody(closing(false), 'Cartão: docs/steps/e01-x.md\n')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /step 1 approved at/)
})

test('o pull request de fechamento que mudou o cartão antes de apagar é recusado', () => {
  const result = runBody(closing(true), 'Cartão: docs/steps/e01-x.md\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^card-changed-after-approval: /)
})

test('um cartão apagado que o corpo não nomeia não vale', () => {
  const result = runBody(closing(false), 'Cartão: docs/steps/e09-y.md\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^card-not-in-construction: /)
})
