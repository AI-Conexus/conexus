// Defect: the production Publish publishes over a red or skipped suite, the night runs something other
// than what the Publish requires or stops running, or a red night opens a new issue every night.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Concurrency = { group: string }
type Job = {
  concurrency?: Concurrency
  uses?: string
  needs?: string | string[]
  if?: string
  permissions?: Record<string, string>
  steps?: { run?: string }[]
}
type Workflow = {
  on: { schedule?: { cron: string }[] }
  concurrency?: Concurrency
  jobs: Record<string, Job>
}

function workflow(name: string): Workflow {
  return parse(readFileSync(resolve(import.meta.dirname, '../.github/workflows', name), 'utf8'))
}

const publish = workflow('publish.yml')
const nightly = workflow('nightly.yml')

/** Whether the job runs only after `suite` succeeded, by `needs`. */
function gated(id: string): boolean {
  return id === 'suite' || [publish.jobs[id]?.needs ?? []].flat().some(gated)
}

test('o Publish só publica depois da suíte inteira, a mesma chamada da noite', () => {
  const gate = publish.jobs.suite
  assert.equal(gate?.uses, './.github/workflows/ci.yml')
  assert.deepEqual(gate, { ...nightly.jobs.suite, needs: 'version' })
  // Nothing narrows the call or lets a later job run over a red suite: no input, no `if`.
  assert.deepEqual(Object.keys(nightly.jobs.suite ?? {}), ['uses', 'permissions'])
  assert.deepEqual(
    Object.entries(publish.jobs).filter(([, job]) => job.if !== undefined),
    [],
  )
  assert.deepEqual(
    Object.keys(publish.jobs).filter((id) => !gated(id)),
    ['version'],
  )
})

test('a noite roda todo dia, e a CI de um chamador não cancela a de outro', () => {
  assert.deepEqual(nightly.on.schedule, [{ cron: '17 9 * * *' }])
  assert.equal(workflow('ci.yml').concurrency?.group, 'ci-${{ github.workflow }}-${{ github.ref }}')
})

/** Runs the night's report step over a fake `gh` that answers `found`, and lists what it wrote. */
function report(found: string): string[] {
  const run = nightly.jobs.report?.steps?.[0]?.run ?? 'exit 2'
  const dir = mkdtempSync(join(tmpdir(), 'conexus-nightly-'))
  try {
    const calls = join(dir, 'calls')
    writeFileSync(
      join(dir, 'gh'),
      '#!/bin/sh\necho "$1 $2 $3" >> "$CALLS"\nif [ "$2" = list ]; then printf %s "$FOUND"; fi\n',
      { mode: 0o755 },
    )
    execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', run], {
      env: { PATH: `${dir}:${process.env.PATH ?? ''}`, CALLS: calls, FOUND: found },
    })
    return readFileSync(calls, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('issue ') && !line.startsWith('issue list'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('uma noite vermelha abre uma issue só, e as seguintes comentam nela', () => {
  assert.deepEqual(report(''), ['issue create --label'])
  assert.deepEqual(report('7 OPEN'), ['issue comment 7'])
  assert.deepEqual(report('7 CLOSED'), ['issue reopen 7', 'issue comment 7'])
  const red = "!cancelled() && github.ref == 'refs/heads/main' && needs.suite.result != 'success'"
  assert.equal(nightly.jobs.report?.if, ['${{', red, '}}'].join(' '))
})
