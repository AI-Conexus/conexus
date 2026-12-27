import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'

const SCRIPT = resolve(import.meta.dirname, 'check-migrations.ts')
const NIL = '00000000-0000-0000-0000-000000000000'
const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'
const THIRD = '33333333-3333-4333-8333-333333333333'
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function git(dir: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: dir,
    stdio: 'ignore',
    timeout: 120_000,
  })
}

function write(dir: string, path: string, content: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), content)
}

function migration(
  dir: string,
  name: string,
  sql: string,
  id: string,
  prev: string,
  ddl: object[] = [],
) {
  write(dir, `apps/server/migrations/${name}/migration.sql`, sql)
  const snapshot = { id, prevIds: [prev], version: '8', dialect: 'postgres', ddl, renames: [] }
  write(dir, `apps/server/migrations/${name}/snapshot.json`, JSON.stringify(snapshot))
}

function tableNamed(name: string): object[] {
  return [{ entityType: 'tables', name, schema: 'public', isRlsEnabled: false }]
}

function commit(dir: string, message: string) {
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', message)
}

/**
 * A repository whose main already holds the first migration; `change` is what the branch does.
 * `step` is what a step branch holds ahead of main, which the branch is based on.
 */
function check(
  change: (dir: string) => void,
  step?: (dir: string) => void,
  env: Record<string, string> = {},
): { status: number | null; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-migrations-'))
  dirs.push(dir)
  git(dir, 'init', '-q', '-b', 'main')
  write(
    dir,
    'apps/server/drizzle.config.ts',
    "export default { dialect: 'postgresql', out: './migrations', schema: './src/**/tables.ts' }\n",
  )
  write(dir, 'apps/server/src/main.ts', 'export const x = 1\n')
  migration(dir, '20260101000000_first', 'CREATE TABLE a (id int);\n', FIRST, NIL)
  commit(dir, 'base')
  if (step !== undefined) {
    git(dir, 'checkout', '-q', '-b', 'step')
    step(dir)
    commit(dir, 'step')
  }
  git(dir, 'checkout', '-q', '-b', 'topic')
  change(dir)
  commit(dir, 'change')
  const base = step === undefined ? 'main' : 'step'
  const run = spawnSync('node', [SCRIPT, '--base', base, '--main', 'main', '--root', dir], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, ...env },
  })
  return { status: run.status, stderr: run.stderr }
}

function second(dir: string, sql: string) {
  migration(dir, '20260102000000_second', sql, SECOND, FIRST)
}

test('aceita uma migração nova que só acrescenta', () => {
  const run = check((dir) => second(dir, 'ALTER TABLE a ADD COLUMN b int;\n'))
  assert.deepEqual(run, { status: 0, stderr: '' })
})

test('recusa uma migração da base alterada', () => {
  const run = check((dir) =>
    migration(dir, '20260101000000_first', 'CREATE TABLE a (id bigint);\n', FIRST, NIL),
  )
  assert.equal(run.status, 1)
  assert.match(run.stderr, /20260101000000_first\/migration\.sql: an applied migration was changed/)
})

test('recusa uma migração da base apagada', () => {
  const run = check((dir) => {
    rmSync(join(dir, 'apps/server/migrations/20260101000000_first'), { recursive: true })
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /an applied migration was deleted/)
})

test('aceita alterar uma migração que ainda não chegou à main', () => {
  const run = check(
    (dir) => second(dir, 'ALTER TABLE a ADD COLUMN c int;\n'),
    (dir) => second(dir, 'ALTER TABLE a ADD COLUMN b int;\n'),
  )
  assert.deepEqual(run, { status: 0, stderr: '' })
})

test('aceita apagar uma migração que ainda não chegou à main', () => {
  const run = check(
    (dir) => rmSync(join(dir, 'apps/server/migrations/20260102000000_second'), { recursive: true }),
    (dir) => second(dir, 'ALTER TABLE a ADD COLUMN b int;\n'),
  )
  assert.deepEqual(run, { status: 0, stderr: '' })
})

test('recusa DROP sem contrato acrescentado a uma migração que ainda não chegou à main', () => {
  const run = check(
    (dir) => second(dir, 'ALTER TABLE a DROP COLUMN id;\n'),
    (dir) => second(dir, 'ALTER TABLE a ADD COLUMN b int;\n'),
  )
  assert.equal(run.status, 1)
  assert.match(run.stderr, /_second\/migration\.sql: DROP or RENAME needs a line "-- contract/)
})

test('recusa alterar uma migração que chegou à main, ainda que a base seja um ramo do passo', () => {
  const run = check(
    (dir) => migration(dir, '20260101000000_first', 'CREATE TABLE a (id bigint);\n', FIRST, NIL),
    (dir) => second(dir, 'ALTER TABLE a ADD COLUMN b int;\n'),
  )
  assert.equal(run.status, 1)
  assert.match(run.stderr, /20260101000000_first\/migration\.sql: an applied migration was changed/)
})

for (const [name, sql] of [
  ['DROP', 'ALTER TABLE a DROP COLUMN id;\n'],
  ['RENAME', 'ALTER TABLE a RENAME COLUMN id TO key;\n'],
] as const) {
  test(`recusa ${name} sem a linha de contrato`, () => {
    const run = check((dir) => second(dir, sql))
    assert.equal(run.status, 1)
    assert.match(run.stderr, /_second\/migration\.sql: DROP or RENAME needs a line "-- contract/)
  })
}

test('recusa a linha de contrato sem motivo', () => {
  const run = check((dir) => second(dir, '-- contract:\nALTER TABLE a DROP COLUMN id;\n'))
  assert.equal(run.status, 1)
})

test('aceita DROP com a linha de contrato e o motivo', () => {
  const run = check((dir) =>
    second(dir, '-- contract: no code reads id since v0.2.0\nALTER TABLE a DROP COLUMN id;\n'),
  )
  assert.deepEqual(run, { status: 0, stderr: '' })
})

test('recusa duas migrações que partem da mesma e criam a mesma tabela', () => {
  const run = check((dir) => {
    const table = [{ entityType: 'tables', name: 't', schema: 'public', isRlsEnabled: false }]
    migration(dir, '20260102000000_second', 'CREATE TABLE t (b int);\n', SECOND, FIRST, table)
    migration(dir, '20260103000000_third', 'CREATE TABLE t (c int);\n', THIRD, FIRST, table)
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /drizzle-kit check refused the migration history/)
})

test('aceita duas migrações que partem da mesma e não se conflitam', () => {
  const run = check((dir) => {
    migration(
      dir,
      '20260102000000_second',
      'CREATE TABLE t (b int);\n',
      SECOND,
      FIRST,
      tableNamed('t'),
    )
    migration(
      dir,
      '20260103000000_third',
      'CREATE TABLE u (c int);\n',
      THIRD,
      FIRST,
      tableNamed('u'),
    )
  })
  assert.deepEqual(run, { status: 0, stderr: '' })
})

for (const [what, code] of [
  ['pg_advisory_lock', 'await tx.execute(sql`select pg_advisory_lock(1)`)'],
  ['pg_try_advisory_lock', 'await tx.execute(sql`select pg_try_advisory_lock(1)`)'],
  ['SET SESSION', 'await tx.execute(sql`SET SESSION statement_timeout = 0`)'],
  ['SET sem LOCAL', 'await tx.execute(sql`SET statement_timeout = 0`)'],
  ['SET TO', 'await tx.execute(sql`set search_path to other`)'],
  ['set_config falso', "await tx.execute(sql`select set_config('a.b', 'c', false)`)"],
] as const) {
  test(`recusa ${what} no servidor`, () => {
    const run = check((dir) => write(dir, 'apps/server/src/modules/a/store.ts', `${code}\n`))
    assert.equal(run.status, 1)
    assert.match(run.stderr, /apps\/server\/src\/modules\/a\/store\.ts: .* \(data D25\)/)
  })
}

test('aceita SET LOCAL e UPDATE ... SET', () => {
  const run = check((dir) =>
    write(
      dir,
      'apps/server/src/modules/a/store.ts',
      "sql`set local statement_timeout = '5s'`\nsql`update hub.starts\n  set at = now()`\ntx.set(x)\n",
    ),
  )
  assert.deepEqual(run, { status: 0, stderr: '' })
})

test('aceita set_config dentro da transação e a trava de transação', () => {
  const run = check((dir) =>
    write(
      dir,
      'apps/server/src/modules/a/store.ts',
      "sql`select set_config('a.b', 'c', true), pg_advisory_xact_lock(1)`\n",
    ),
  )
  assert.deepEqual(run, { status: 0, stderr: '' })
})

test('um git morto por sinal não responde que a migração é nova', () => {
  const bin = mkdtempSync(join(tmpdir(), 'conexus-migrations-git-'))
  dirs.push(bin)
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8', timeout: 10_000 })
  const killed = `#!/bin/sh\nif [ "$1" = cat-file ]; then kill -KILL $$; fi\nexec ${real.trim()} "$@"\n`
  writeFileSync(join(bin, 'git'), killed, { mode: 0o755 })
  const run = check(
    (dir) => write(dir, 'apps/server/migrations/20260101000000_first/migration.sql', 'SELECT 1;\n'),
    undefined,
    { PATH: `${bin}:${process.env.PATH}` },
  )
  assert.equal(run.status, 1, run.stderr)
  assert.match(run.stderr, /git cat-file gave no answer/)
})
