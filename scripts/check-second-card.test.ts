import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'

// One card per track (delivery L1, L5): Dados, Agentes e Apps and Redesenho. The old values are
// aliases: pattern- is Dados, assistente and harness are Agentes e Apps, desenho is Redesenho, and a
// card with no line is a card from before the tracks.
const SCRIPT = resolve(import.meta.dirname, 'check-second-card.ts')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function check(cards: Record<string, string>, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-second-card-'))
  dirs.push(dir)
  const files: Record<string, string> = {}
  for (const [name, text] of Object.entries(cards)) files[`docs/steps/${name}`] = text
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return spawnSync('node', [SCRIPT, dir], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, CONEXUS_DRAFT: '', ...env },
  })
}

test('aceita um cartão por trilho: antigo sem linha, Dados e Redesenho', () => {
  const run = check({
    'e01-a.md': 'a\n',
    'pattern-e02-b.md': 'b\n',
    'e03-c.md': '# c\n\nTrilho: desenho\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('recusa dois cartões do trilho de desenho, nomeando o trilho', () => {
  const run = check({
    'e03-a.md': '# a\n\nTrilho: desenho\n',
    'e04-b.md': '# b\n\nTrilho: desenho\n',
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /second-card: docs\/steps: redesenho: /)
})

test('o marcador de trilho só vale nas primeiras linhas', () => {
  const run = check({
    'e01-a.md': 'a\n',
    'e03-c.md': `${'x\n'.repeat(6)}Trilho: desenho\n`,
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /second-card: docs\/steps: frontier: /)
})

test('aceita um cartão do trilho do Assistente ao lado de um da fronteira', () => {
  const run = check({
    'e01-a.md': 'a\n',
    'e05-d.md': '# d\n\nTrilho: assistente\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('recusa dois cartões do trilho do Assistente, nomeando o trilho', () => {
  const run = check({
    'e05-a.md': '# a\n\nTrilho: assistente\n',
    'e06-b.md': '# b\n\nTrilho: assistente\n',
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /second-card: docs\/steps: agentes-e-apps: /)
})

test('o Assistente e o harness são o mesmo trilho, Agentes e Apps, e dois cartões deles são recusados', () => {
  const run = check({
    'a-previa.md': '# a\n\nTrilho: assistente\n',
    'uma-ficha.md': '# b\n\nTrilho: harness\n',
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /second-card: docs\/steps: agentes-e-apps: /)
})

test('um cartão de Dados e um de Agentes e Apps convivem, com a pontuação depois do nome', () => {
  const run = check({
    'a-ontologia.md': '# a\n\nTrilho: dados\n',
    'o-projeto.md': '# b\n\nTrilho: agentes e apps. Identidade é da Plataforma.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

function gitIn(dir: string, ...gitArgs: string[]) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...gitArgs], {
    cwd: dir,
    timeout: 120_000,
  })
}

function added(cards: Record<string, string>, ...args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-second-card-'))
  dirs.push(dir)
  gitIn(dir, 'init', '-q', '-b', 'main')
  mkdirSync(join(dir, 'docs/steps'), { recursive: true })
  writeFileSync(join(dir, 'docs/steps/velho.md'), 'um cartão de antes das trilhas\n')
  gitIn(dir, 'add', '.')
  gitIn(dir, 'commit', '-q', '-m', 'base')
  gitIn(dir, 'checkout', '-q', '-b', 'topic')
  for (const [name, text] of Object.entries(cards))
    writeFileSync(join(dir, 'docs/steps', name), text)
  gitIn(dir, 'add', '.')
  gitIn(dir, 'commit', '-q', '-m', 'cards', '--allow-empty')
  return spawnSync('node', [SCRIPT, dir, ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, CONEXUS_DRAFT: 'true' },
  })
}

test('cartão novo sem Trilho é recusado, e o antigo sem Trilho segue aceito', () => {
  const run = added({ 'novo.md': '# novo\n\nsem linha\n' }, '--base', 'main')
  assert.equal(run.status, 1)
  assert.match(run.stderr, /second-card: docs\/steps\/novo\.md: a new card needs a "Trilho:" line/)
  assert.doesNotMatch(run.stderr, /velho/)
  assert.equal(added({}, '--base', 'main').status, 0)
  assert.equal(added({ 'novo.md': 'sem linha\n' }).status, 0, 'without --base nothing is added')
})

test('cartão novo com um dos três trilhos da L1, ou um apelido, é aceito', () => {
  for (const line of ['dados', 'agentes e apps.', 'redesenho', 'desenho', 'assistente']) {
    const run = added({ 'novo.md': `# novo\n\nTrilho: ${line}\n` }, '--base', 'main')
    assert.equal(run.status, 0, `${line}: ${run.stderr}`)
  }
  for (const line of ['fronteira', 'dadosx', 'dados-x'])
    assert.equal(
      added({ 'novo.md': `# novo\n\nTrilho: ${line}\n` }, '--base', 'main').status,
      1,
      line,
    )
})

test('um pull request em rascunho aceita o segundo cartão da trilha; fora do rascunho, recusa', () => {
  const cards = { 'e01-a.md': 'a\n', 'e02-b.md': 'b\n' }
  assert.equal(check(cards, { CONEXUS_DRAFT: 'true' }).status, 0)
  assert.equal(check(cards, { CONEXUS_DRAFT: 'false' }).status, 1)
})
