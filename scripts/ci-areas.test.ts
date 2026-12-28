// Defect: a pull request skips a suite whose package depends on what it changed, runs the server
// suite for a screen, loses a never-rerun case, or `ci` ends green over a job that was skipped
// although its area changed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { commit, git, scope, workflow, workspace } from './ci-scope-lab.ts'
import { NEVER_RERUN } from './rerun-exempt.ts'
import { filesOf } from './server-shards.ts'

const AREAS = ['code', 'server', 'web', 'extraction', 'image', 'connectors']

/** The areas the scope step turns on for a pull request that changes `paths`. */
function changed(...paths: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-areas-'))
  try {
    const base = workspace(dir)
    commit(dir, Object.fromEntries(paths.map((path) => [path, path])))
    return on(scope(dir, base))
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
}

function on(output: string): string {
  const lines = output.split('\n')
  assert.deepEqual(
    lines.map((line) => line.split('=')[0]),
    AREAS,
  )
  return lines
    .filter((line) => line.endsWith('=true'))
    .map((line) => line.split('=')[0])
    .join(' ')
}

const EVERY = AREAS.join(' ')

test('um pull request só de um programa não liga o outro', () => {
  assert.equal(changed('apps/web/src/main.tsx'), 'code web image')
  assert.equal(changed('apps/web/AGENTS.md', 'docs/a.md'), 'code web image')
  assert.equal(changed('apps/server/src/a.ts'), 'code server image')
  assert.equal(changed('apps/extraction/src/a.py'), 'code extraction')
  assert.equal(changed('apps/server/a.ts', 'apps/web/a.ts'), 'code server web image')
})

test('um pacote liga todos os que dependem dele, pelo grafo do workspace', () => {
  assert.equal(changed('packages/contracts/src/a.ts'), 'code server web image')
  assert.equal(changed('packages/app-contract/src/a.ts'), 'code server web image')
  assert.equal(changed('packages/client/src/a.ts'), 'code web image')
  assert.equal(changed('packages/app-authoring/src/a.ts'), 'code server image')
  assert.equal(changed('packages/connectors/src/a.ts'), 'code server extraction image connectors')
  assert.equal(
    changed('packages/connector-sdk/src/a.ts'),
    'code server extraction image connectors',
  )
  // No program depends on them: the packages job, which always runs, holds their suites.
  assert.equal(changed('apps/app-dispatcher/src/a.ts'), 'code')
  // The Python suite runs the tap, and through it the connectors' doubles (tests/conftest.py).
  assert.equal(changed('apps/extraction/tap/src/test-double.ts'), 'code extraction')
  assert.equal(
    changed('packages/connectors/src/sankhya/fake.ts'),
    'code server extraction image connectors',
  )
})

test('o conjunto do Lab, escrito pelo gerador, liga também a suíte dele', () => {
  assert.match(changed('packages/evals/fixtures/lab-pt.dataset.json'), /\bextraction\b/)
  assert.doesNotMatch(changed('packages/evals/src/a.ts'), /\bextraction\b/)
})

test('um arquivo fora de todo pacote liga tudo', () => {
  for (const path of [
    'pnpm-lock.yaml',
    'tsconfig.base.json',
    '.github/workflows/ci.yml',
    'scripts/a.ts',
    'tests/e2e/a.test.ts',
    'infra/hub.Dockerfile',
    'releases/note.md',
  ])
    assert.equal(changed(path), EVERY, path)
  assert.equal(changed('apps/web/a.ts', 'scripts/a.ts'), EVERY)
})

test('um pull request só de documentos não liga área nenhuma', () => {
  assert.equal(
    changed('docs/a.md', 'docs/explanation/a.md', '.agents/a.md', 'AGENTS.md', 'README.md'),
    '',
  )
})

test('fora do pull request tudo liga, mesmo com uma mudança de uma área só', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-areas-full-'))
  try {
    const base = workspace(dir)
    const tip = commit(dir, { 'apps/web/a.ts': 'a' })
    assert.equal(on(scope(dir, base, 'scope', true)), EVERY)
    assert.equal(scope(dir, base, 'site', true), 'run=true')
    // A call with no base compares HEAD with itself.
    assert.equal(on(scope(dir, tip)), EVERY)
    // A move out of a package still counts for the package it left.
    git(dir, 'mv', 'apps/web/a.ts', 'docs.md.ts')
    git(dir, 'mv', 'docs.md.ts', 'apps/server-a.ts')
    commit(dir, {})
    assert.match(on(scope(dir, tip)), /\bweb\b/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
})

/** The server files of the `never` shard, from the repository root. */
function filesOfServer(root: string): string[] {
  const from = process.cwd()
  process.chdir(join(root, 'apps/server'))
  try {
    return filesOf('never').map((file) => `apps/server/${file}`)
  } finally {
    process.chdir(from)
  }
}

// Who runs a never-rerun file on a pull request that does not reach its area.
test('todo arquivo que nunca ganha segunda rodada roda em todo pull request', () => {
  const root = resolve(import.meta.dirname, '..')
  const server = filesOfServer(root)
  const runs: ((file: string) => boolean)[] = [
    // The server job's `never` shard.
    (file) => server.includes(file),
    // web-unit's `test:unit:never` and web's `test:browser:never`.
    (file) => /^apps\/web\/src\/.+\.test\.tsx$/.test(file),
    (file) => /^apps\/web\/.+\.test\.ts$/.test(file),
    // e2e's `e2e:never`.
    (file) => /^tests\/e2e\/.+\.test\.ts$/.test(file),
    // The packages job, and the check job's test:scripts, run every time.
    (file) => /^(packages\/|apps\/app-(test-)?dispatcher|scripts\/)/.test(file),
  ]
  const listed = [...NEVER_RERUN.files, ...NEVER_RERUN.tests.map((entry) => entry.file)]
  assert.deepEqual(
    listed.filter((file) => !runs.some((runner) => runner(file))),
    [],
  )
  assert.ok(server.length > 50, `${server.length}`)
  assert.deepEqual(globSync(listed, { cwd: root }).length, new Set(listed).size)
})

const aggregate = workflow.jobs.ci?.steps[0]
const lines = (aggregate?.env?.RESULTS ?? '').trim().split('\n')

function areasRead(text: string): string[] {
  return [...new Set([...text.matchAll(/needs\.scope\.outputs\.(\w+)/g)].map((m) => m[1] ?? ''))]
}

test('o ci julga cada job pela mesma área que o liga', () => {
  const jobs = lines.map((line) => line.split(' ')[0])
  assert.deepEqual(
    jobs.toSorted(),
    Object.keys(workflow.jobs)
      .filter((id) => !['ci', 'flaky'].includes(id))
      .toSorted(),
  )
  for (const line of lines) {
    const id = line.split(' ')[0] ?? ''
    assert.deepEqual(areasRead(line), areasRead(workflow.jobs[id]?.if ?? ''), id)
  }
})

/** Runs the aggregator's own script over one line per job, as `job result area-changed`. */
function ci(...results: string[]): number | null {
  return spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', aggregate?.run ?? 'exit 2'], {
    env: { PATH: process.env.PATH ?? '', RESULTS: `${results.join('\n')}\n` },
    encoding: 'utf8',
  }).status
}

test('o ci aceita um job pulado só quando a área dele não mudou', () => {
  assert.equal(ci('check success true', 'server skipped false', 'web success true'), 0)
  assert.equal(ci('server skipped true', 'web success true'), 1)
  assert.equal(ci('server skipped ', 'web success true'), 1)
  assert.equal(ci('server cancelled false'), 1)
  assert.equal(ci('server failure false'), 1)
  assert.equal(ci('server failure true', 'web success true'), 1)
})
