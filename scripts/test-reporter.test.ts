import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { after, test } from 'node:test'

const REPORTER = resolve(import.meta.dirname, 'test-reporter.ts')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function directory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-reporter-'))
  dirs.push(dir)
  return dir
}

function run(source: string, extra: Record<string, string> = {}) {
  const dir = directory()
  writeFileSync(join(dir, 'x.test.ts'), source)
  const { NODE_TEST_CONTEXT: _outer, GITHUB_STEP_SUMMARY: _summary, ...env } = process.env
  return spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, join(dir, 'x.test.ts')], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...env, ...extra },
  })
}

test('passa com um teste que roda', () => {
  assert.equal(run("import test from 'node:test'\ntest('a', () => {})\n").status, 0)
})

// slow: each of the two rows waits past the 3 s limit the case is about
test('um teste novo acima de 3 s avisa sem reprovar, salvo se disser por quê', () => {
  const source = [
    "import test from 'node:test'",
    "test('espera', async () => { await new Promise((resolve) => setTimeout(resolve, 3_100)) })",
  ].join('\n')
  const dir = directory()
  writeFileSync(join(dir, 'x.test.ts'), source)
  const file = relative(resolve(import.meta.dirname, '..'), join(dir, 'x.test.ts'))
  const { NODE_TEST_CONTEXT: _outer, GITHUB_STEP_SUMMARY: _summary, ...env } = process.env
  for (const explained of [false, true]) {
    const result = spawnSync(
      'node',
      ['--test', `--test-reporter=${REPORTER}`, join(dir, 'x.test.ts')],
      {
        encoding: 'utf8',
        timeout: 120_000,
        env: {
          ...env,
          GITHUB_ACTIONS: '',
          CONEXUS_NEW_TESTS: JSON.stringify([{ file, name: 'espera', explained }]),
        },
      },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /^New tests of .*: 1, 3\.\d s$/m)
    assert.equal(
      result.stdout.includes(`warning: slow-new-test: ${file}: espera`),
      !explained,
      result.stdout,
    )
  }
})

test('a lista dos mais lentos: o resumo do passo traz o teste mais lento primeiro, com o arquivo', () => {
  const summary = join(directory(), 'summary.md')
  const source = [
    "import test from 'node:test'",
    "test('rápido | com barra', () => {})",
    "test('lento', async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })",
  ].join('\n')
  const result = run(source, { GITHUB_STEP_SUMMARY: summary, npm_package_name: '@conexus/x' })
  assert.equal(result.status, 0, result.stderr)
  const table = readFileSync(summary, 'utf8')
  assert.match(table, /^### Slowest tests of @conexus\/x: \d+ s in all$/m)
  const tests = [...table.matchAll(/^\| \d+\.\d \| \S*x\.test\.ts \| (.*) \|$/gm)].map(
    (row) => row[1],
  )
  assert.deepEqual(tests, ['lento', 'rápido \\| com barra'])
})

test('o tempo de cada arquivo: o resumo e o log trazem a soma dos testes de cada arquivo', () => {
  const summary = join(directory(), 'summary.md')
  const source = [
    "import { describe, test } from 'node:test'",
    'const wait = () => new Promise((resolve) => setTimeout(resolve, 300))',
    "describe('grupo', () => { test('a', wait); test('b', wait) })",
    "test('c', () => {})",
  ].join('\n')
  const result = run(source, { GITHUB_STEP_SUMMARY: summary, npm_package_name: '@conexus/x' })
  assert.equal(result.status, 0, result.stderr)
  const row = /^\| (\d+\.\d) \| \S*x\.test\.ts \|$/m
  for (const text of [readFileSync(summary, 'utf8'), result.stdout]) {
    assert.match(text, /^### Test files of @conexus\/x$/m)
    assert.ok(Number(row.exec(text)?.[1]) >= 0.6, text)
  }
})

test('o tempo de um corredor compartilhado: a tabela traz o arquivo que rodou, não o corredor', () => {
  const dir = directory()
  writeFileSync(
    join(dir, 'runner.ts'),
    [
      "import { test } from 'node:test'",
      'export function runner(): void {',
      "  test('lento', () => new Promise((resolve) => setTimeout(resolve, 300)))",
      '}',
      '',
    ].join('\n'),
  )
  writeFileSync(join(dir, 'a.test.ts'), "import { runner } from './runner.ts'\nrunner()\n")
  writeFileSync(join(dir, 'b.test.ts'), "import test from 'node:test'\ntest('b', () => {})\n")
  const { NODE_TEST_CONTEXT: _outer, GITHUB_STEP_SUMMARY: _summary, ...env } = process.env
  const result = spawnSync(
    'node',
    [
      '--test',
      '--test-concurrency=1',
      `--test-reporter=${REPORTER}`,
      join(dir, 'a.test.ts'),
      join(dir, 'b.test.ts'),
    ],
    {
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...env, GITHUB_STEP_SUMMARY: join(dir, 'summary.md'), npm_package_name: '@conexus/x' },
    },
  )
  assert.equal(result.status, 0, result.stderr)
  const rows = [...result.stdout.matchAll(/^\| (\d+\.\d) \| \S*?([\w.-]+\.ts) \|$/gm)]
  assert.deepEqual(rows.map((row) => row[2]).toSorted(), ['a.test.ts', 'b.test.ts'])
  assert.ok(Number(rows.find((row) => row[2] === 'a.test.ts')?.[1]) >= 0.3, result.stdout)
})

function runRelative(files: Record<string, string>) {
  const dir = directory()
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, name), source)
  const { NODE_TEST_CONTEXT: _outer, GITHUB_STEP_SUMMARY: _summary, ...env } = process.env
  return spawnSync(
    'node',
    ['--test', '--test-concurrency=1', `--test-reporter=${REPORTER}`, ...Object.keys(files)],
    {
      encoding: 'utf8',
      cwd: dir,
      timeout: 120_000,
      env: { ...env, GITHUB_STEP_SUMMARY: join(dir, 'summary.md'), npm_package_name: '@conexus/x' },
    },
  )
}

const PASSING = "import test from 'node:test'\ntest('t', () => {})\n"

test('arquivos por caminho relativo: a tabela lista todos, como a CI os passa', () => {
  const result = runRelative({ 'a.test.ts': PASSING, 'b.test.ts': PASSING, 'c.test.ts': PASSING })
  assert.equal(result.status, 0, result.stderr)
  const rows = [...result.stdout.matchAll(/^\| \d+\.\d \| (\S+\.test\.ts) \|$/gm)]
  assert.deepEqual(rows.map((row) => row[1]).toSorted(), ['a.test.ts', 'b.test.ts', 'c.test.ts'])
})

test('arquivos por caminho relativo: o arquivo sem teste falha o job', () => {
  const result = runRelative({ 'a.test.ts': PASSING, 'empty.test.ts': 'export {}\n' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^zero-tests: no test ran in .*empty\.test\.ts$/m)
})

test('recusa zero testes', () => {
  const result = run('export {}\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^zero-tests: /m)
})

test('recusa pular sem opt-in', () => {
  const result = run("import test from 'node:test'\ntest('a', { skip: 'later' }, () => {})\n")
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^skip-without-opt-in: a$/m)
})

test('aceita pular com opt-in', () => {
  const source =
    "import test from 'node:test'\ntest('a', { skip: 'opt-in: needs a key' }, () => {})\ntest('b', () => {})\n"
  assert.equal(run(source).status, 0)
})

test('linha crua: recusa o que não é uma linha de registro com nível e código', () => {
  const source = [
    "import test from 'node:test'",
    "test('a', () => {",
    "  process.stdout.write('# SERVER_ERROR: x\\n')",
    '  process.stderr.write(\'{"level":50,"msg":"not a code"}\\n\')',
    '  process.stdout.write(\'{"level":30,"level":30,"msg":"TWO_LEVELS"}\\n\')',
    '})',
  ].join('\n')
  const result = run(source)
  assert.equal(result.status, 1)
  assert.equal(result.stderr.match(/^raw-output: /gm)?.length, 3, result.stderr)
  assert.match(result.stderr, /^raw-output: .*x\.test\.ts: # SERVER_ERROR: x$/m)
})

test('linha crua: aceita a linha de registro com um nível e um código', () => {
  const source =
    'import test from \'node:test\'\ntest(\'a\', () => {\n  process.stdout.write(\'{"level":30,"msg":"LISTENING"}\\n\')\n})\n'
  const result = run(source)
  assert.equal(result.status, 0, result.stderr)
})

test('linha crua: aceita a linha de registro cujo valor aninhado tem a chave level', () => {
  const source =
    'import test from \'node:test\'\ntest(\'a\', () => {\n  process.stdout.write(\'{"level":30,"msg":"LISTENING","err":{"level":"x","text":"{\\\\"level\\\\":1}"}}\\n\')\n})\n'
  const result = run(source)
  assert.equal(result.status, 0, result.stderr)
})

test('linha crua: aceita a linha de registro com level aninhado e espaço em volta dos dois pontos', () => {
  const source = [
    "import test from 'node:test'",
    "test('a', () => {",
    '  process.stdout.write(\'{"level":30,"msg":"PROBE","err":{"level":"nested"}}\\n\')',
    '  process.stdout.write(\'{"level" : 30,"msg":"SPACED"}\\n\')',
    '})',
  ].join('\n')
  const result = run(source)
  assert.equal(result.status, 0, result.stderr)
})

test('linha crua: recusa sem travar a linha com aspas sem fechar', async () => {
  const source = [
    "import test from 'node:test'",
    "test('a', () => {",
    "  process.stdout.write('raw \"unterminated\\n')",
    '  process.stdout.write(\'{"level":30,"msg":"LISTENING\\n\')',
    '})',
  ].join('\n')
  const file = join(directory(), 'x.test.ts')
  writeFileSync(file, source)
  const { NODE_TEST_CONTEXT: _outer, ...env } = process.env
  const child = spawn('node', ['--test', `--test-reporter=${REPORTER}`, file], {
    env,
    detached: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    stderr += text
  })
  const hung = setTimeout(() => process.kill(-Number(child.pid), 'SIGKILL'), 20_000)
  const [status] = await once(child, 'close')
  clearTimeout(hung)
  assert.equal(status, 1, `the reporter hung or passed: ${stderr}`)
  assert.equal(stderr.match(/^raw-output: /gm)?.length, 2, stderr)
})
