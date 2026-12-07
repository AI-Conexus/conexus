// Defect: a pull request skips a suite that reads what it changed, runs the server suite for a screen,
// or `ci` ends green over a job that was skipped although its area changed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit, git, scope, workflow } from './ci-scope-lab.ts'

const AREAS = ['code', 'server', 'web', 'extraction', 'image', 'connectors']

/** The areas the scope step turns on for a pull request that changes `paths`. */
function changed(...paths: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-areas-'))
  try {
    git(dir, 'init', '-q')
    const base = commit(dir, { 'base.txt': 'base' })
    commit(dir, Object.fromEntries(paths.map((path) => [path, path])))
    const lines = scope(dir, base).split('\n')
    assert.deepEqual(
      lines.map((line) => line.split('=')[0]),
      AREAS,
    )
    return lines
      .filter((line) => line.endsWith('=true'))
      .map((line) => line.split('=')[0])
      .join(' ')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
}

const ALL = 'code server web extraction image'

test('um pull request só de apps/web não liga o server', () => {
  assert.equal(changed('apps/web/src/main.tsx'), 'code web image')
  assert.equal(changed('apps/web/AGENTS.md', 'docs/a.md'), 'code web image')
})

test('um pacote compartilhado, ou um caminho que nenhuma área conhece, liga tudo', () => {
  assert.equal(changed('packages/hub-api/src/a.ts'), ALL)
  assert.equal(changed('packages/connectors/src/a.ts'), `${ALL} connectors`)
  assert.equal(changed('packages/connector-sdk/src/a.ts'), `${ALL} connectors`)
  assert.equal(changed('.github/workflows/ci.yml'), `${ALL} connectors`)
  for (const path of [
    'pnpm-lock.yaml',
    'scripts/a.ts',
    'tests/e2e/a.test.ts',
    'infra/hub.Dockerfile',
    'apps/edge/src/a.ts',
    'apps/extraction/tap/src/a.ts',
    'releases/note.md',
    'knowledge/a.md',
  ])
    assert.equal(changed(path), ALL, path)
  assert.equal(changed('apps/web/a.ts', 'packages/client/src/a.ts'), ALL)
})

test('cada área liga também quem lê os arquivos dela', () => {
  assert.equal(changed('apps/server/src/a.ts'), 'code server image')
  assert.equal(changed('apps/extraction/src/a.py'), 'code extraction')
  // The server reads the task schemas and scans the Python tests.
  assert.equal(changed('apps/extraction/contract/copy-task.schema.json'), 'code server extraction')
  assert.equal(changed('apps/extraction/tests/conftest.py'), 'code server extraction')
  // The Python tests' double answers with the server's AWS recordings.
  assert.equal(
    changed('apps/server/src/platform/recordings/aws/a.json'),
    'code server extraction image',
  )
  assert.equal(changed('apps/server/a.ts', 'apps/web/a.ts'), 'code server web image')
})

test('um pull request só de documentos não liga área nenhuma', () => {
  assert.equal(changed('docs/a.md', 'AGENTS.md'), '')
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
