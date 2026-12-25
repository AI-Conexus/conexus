// Defect: the production Publish publishes over a red or skipped suite, the night runs something other
// than what the Publish requires or stops running, a red night opens a new issue every night, or a
// third party that is down stops the Publish, or what it does answer no longer does.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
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
  with?: Record<string, unknown>
  permissions?: Record<string, string>
  steps?: { name?: string; run?: string; env?: Record<string, string> }[]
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
  // The one difference: in the Publish a third party that is down warns; the night turns red.
  assert.deepEqual(gate, {
    ...nightly.jobs.suite,
    needs: 'version',
    with: { 'outage-warns': true },
  })
  // Nothing narrows the call or lets a later job run over a red suite: no other input, no `if`.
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

/** One `${{ … }}` of a workflow, as the file spells it. */
function expression(body: string): string {
  return ['${{', body, '}}'].join(' ')
}

const ci = workflow('ci.yml')
const audit = ci.jobs.check?.steps?.find((step) => step.name === 'pnpm audit')

/** A registry whose audit endpoint answers `status` and `body`, or, with none, refuses the call. */
async function registry(answer?: { status: number; body: string }) {
  const server = createServer((request, response) => {
    request.resume()
    request.on('end', () => {
      response.writeHead(answer?.status ?? 500, { 'content-type': 'application/json' })
      response.end(answer?.body)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  assert.ok(typeof address === 'object' && address)
  const url = `http://127.0.0.1:${address.port}/`
  if (!answer) server.close()
  return { url, close: () => server.close() }
}

/** The audit step's own script, with the real pnpm over this repository's lockfile. */
async function audited(flag: string, answer?: { status: number; body: string }) {
  const { url, close } = await registry(answer)
  try {
    return await new Promise<{ code: number; warned: boolean; out: string }>((done) => {
      execFile(
        'bash',
        ['--noprofile', '--norc', '-eo', 'pipefail', '-c', audit?.run ?? 'exit 2'],
        {
          cwd: resolve(import.meta.dirname, '..'),
          env: {
            ...process.env,
            OUTAGE_FLAG: flag,
            pnpm_config_registry: url,
            pnpm_config_fetch_retries: '0',
          },
        },
        (error, out) =>
          done({ code: Number(error?.code ?? 0), warned: out.includes('::warning::'), out }),
      )
    })
  } finally {
    close()
  }
}

test('o pnpm audit: o registry fora do ar só avisa no Publish, e a vulnerabilidade crítica falha', async () => {
  const flag = '--ignore-registry-errors'
  assert.equal(audit?.env?.OUTAGE_FLAG, expression(`inputs.outage-warns && '${flag}' || ''`))
  const down = { status: 503, body: 'down' }
  const critical = {
    status: 200,
    body: JSON.stringify({
      zod: [{ id: 1, title: 'planted', severity: 'critical', vulnerable_versions: '*', url: 'x' }],
    }),
  }
  for (const answer of [down, undefined]) {
    const elsewhere = await audited('', answer)
    assert.deepEqual([elsewhere.code, elsewhere.warned], [1, false])
    const published = await audited(flag, answer)
    assert.deepEqual([published.code, published.warned], [0, true])
  }
  const found = await audited(flag, critical)
  assert.deepEqual([found.code, found.warned], [1, false])
  assert.match(found.out, /planted/)
  const clean = await audited(flag, { status: 200, body: '{}' })
  assert.deepEqual([clean.code, clean.warned], [0, false])
})

test('a conferência do Sankhya recebe do chamador se a queda só avisa', () => {
  const step = ci.jobs['sankhya-docs']?.steps?.find((s) => s.run?.endsWith('run test:docs'))
  assert.equal(step?.env?.SANKHYA_OUTAGE_WARNS, expression('inputs.outage-warns || false'))
})
