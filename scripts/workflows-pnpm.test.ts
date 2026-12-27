// Defect: a script or a workflow still speaks npm to pnpm, a required check loses its job's name, or
// a job installs what it does not run.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = { uses?: string; run?: string; if?: string }
type Workflow = { jobs: Record<string, { name?: string; steps?: Step[] }> }

const ROOT = resolve(import.meta.dirname, '..')

function workflow(name: string): Workflow {
  return parse(readFileSync(resolve(ROOT, '.github/workflows', name), 'utf8'))
}

test('nenhum `pnpm run` passa `--` adiante: o pnpm o entrega ao script como argumento', () => {
  const manifests = globSync(['package.json', 'apps/**/package.json', 'packages/*/package.json'], {
    cwd: ROOT,
    exclude: ['**/node_modules/**'],
  })
  const scripts = manifests.flatMap((file) => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'))
    return Object.values(manifest.scripts ?? {}).map((script) => `${file}: ${script}`)
  })
  const steps = globSync('.github/**/*.yml', { cwd: ROOT }).flatMap((file) =>
    readFileSync(resolve(ROOT, file), 'utf8')
      .split('\n')
      .map((line) => `${file}: ${line}`),
  )
  const passed = [...scripts, ...steps].filter((line) => /\bpnpm\b[^\n]*\brun \S+ -- /.test(line))
  assert.deepEqual(passed, [])
})

// GitHub counts a skipped job as a passed required check, and shows a skipped job's name expression
// unread: on a draft no check carries a required name.
test('os checks exigidos `ci` e `processo` vêm de jobs com esses nomes, que o rascunho pulado não leva', () => {
  for (const name of ['ci', 'processo']) {
    const { jobs } = workflow(`${name}.yml`)
    const expression = `github.event.pull_request.draft && '${name} em rascunho' || '${name}'`
    assert.equal(jobs[name]?.name, ['${{', expression, '}}'].join(' '), name)
  }
})

test('a volta da borda instala uma versão pnpm com a ação, e uma anterior com npm ci', () => {
  const steps = workflow('rollback.yml').jobs.edge?.steps ?? []
  const pnpm = steps.find((step) => step.if?.includes("hashFiles('pnpm-lock.yaml')"))
  assert.equal(pnpm?.uses, './tooling/.github/actions/install')
  const npm = steps.filter((step) => step.if?.includes("hashFiles('package-lock.json')"))
  assert.ok(npm.some((step) => step.run === 'npm ci'))
  for (const step of [pnpm, ...npm]) {
    assert.match(
      step?.if ?? '',
      /hashFiles\('apps\/app-dispatcher\/package\.json', 'apps\/edge\/package\.json'\) != ''/,
    )
  }
})

test('o job site instala e roda só o site, sem script da raiz', () => {
  const steps = workflow('ci.yml').jobs.site?.steps ?? []
  const runs = steps.flatMap((step) => step.run?.split('\n') ?? [])
  assert.deepEqual(
    runs.filter((line) => /\bp?npm\b/.test(line)),
    [
      'pnpm --dir site install --frozen-lockfile',
      'pnpm --dir site run build',
      'pnpm --dir site test',
    ],
  )
})
