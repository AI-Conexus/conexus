import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = {
  id?: string
  name?: string
  uses?: string
  run?: string
  if?: string
  with?: Record<string, unknown>
  env?: Record<string, string>
}
type Job = {
  env?: Record<string, string>
  if?: string
  needs?: string | string[]
  permissions?: Record<string, string>
  'runs-on'?: unknown
  environment?: string
  outputs?: Record<string, string>
  /** A call of another workflow, which has no steps of its own. */
  uses?: string
  secrets?: Record<string, string>
  steps: Step[]
}
type Workflow = { on: Record<string, unknown>; jobs: Record<string, Job> }

const FOLDER = resolve(import.meta.dirname, '../.github/workflows')

function text(name: string): string {
  return readFileSync(resolve(FOLDER, name), 'utf8')
}

function workflow(name: string): Workflow {
  return parse(text(name))
}

// The workflows' own expressions, as GitHub reads them.
const SHA = ['${{', 'github.sha', '}}'].join(' ')
const VERSION = ['${{', 'inputs.version', '}}'].join(' ')
const RECORDED = ['${{', 'needs.record.outputs.reference', '}}'].join(' ')
const RECORDED_TEMPLATE = ['${{', 'needs.record.outputs.template', '}}'].join(' ')
const BUILT_TEMPLATE = ['${{', 'needs.template.outputs.template', '}}'].join(' ')
const NOTE_VERSION = ['${{', 'needs.version.outputs.version', '}}'].join(' ')
const publish = workflow('publish.yml')
const publishTeste = workflow('publish-teste.yml')
const builderTemplate = workflow('builder-template.yml')
const rollback = workflow('rollback.yml')
const ci = workflow('ci.yml')
const awsPlatform = workflow('aws-platform.yml')

test('a nota cria a tag e a Release antes da imagem, o Hub vem depois da imagem, do template e da plataforma da AWS, e a borda depois do Hub', () => {
  const { jobs } = publish
  assert.equal(String([jobs.release?.needs, jobs.image?.needs]), 'version,suite,version,release')
  assert.deepEqual(jobs.deploy?.needs, ['version', 'image', 'template', 'aws-platform'])
  assert.deepEqual([jobs['aws-platform']?.needs, jobs.edge?.needs], ['image', 'deploy'])
  assert.equal(jobs['aws-platform']?.uses, './.github/workflows/aws-platform.yml')
  const note = jobs.version?.steps.find((step) => step.id === 'note')
  assert.match(note?.run ?? '', /^node scripts\/release-note\.ts publish .+ >> "\$GITHUB_OUTPUT"$/)
  assert.match(String(jobs.version?.outputs?.version), /\bsteps\.note\.outputs\.version\b/)
  const create = jobs.release?.steps.find((step) => step.run?.includes('gh release create'))
  assert.match(create?.run ?? '', /create "\$VERSION" --target "\$GITHUB_SHA" .+ note\.md /s)
  const steps = Object.values(jobs).flatMap((job) => job.steps ?? [])
  const versions = new Set(steps.filter((s) => s.env?.VERSION).map((s) => s.env?.VERSION))
  assert.deepEqual(versions, new Set([NOTE_VERSION]))
})

test('os zips do Recados saem de uma máquina nova do GitHub, depois da imagem', () => {
  assert.equal(publish.jobs.apps?.needs, 'image')
  assert.equal(publish.jobs.apps?.['runs-on'], 'ubuntu-24.04')
  assert.deepEqual(publish.jobs['apps-release']?.needs, ['version', 'apps'])
  assert.equal(publish.jobs['apps-release']?.['runs-on'], 'ubuntu-24.04')
})

test('nenhum trabalho que instala dependências tem um token que escreve no repositório', () => {
  const { jobs } = publish
  const writers = Object.keys(jobs).filter((id) => jobs[id]?.permissions?.contents === 'write')
  assert.deepEqual(writers, ['release', 'apps-release'])
  for (const workflow of [publish, publishTeste, builderTemplate, rollback, ci]) {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (job.permissions?.contents !== 'write') continue
      const installs = (job.steps ?? []).filter(
        (step) =>
          step.uses?.startsWith('actions/checkout@') ||
          step.uses === './.github/actions/install' ||
          /\bp?npm\b/.test(step.run ?? ''),
      )
      assert.deepEqual(installs, [], name)
    }
  }
})

test('a volta acha o registro antes de mexer na borda, e põe a borda de volta antes do Hub', () => {
  assert.equal(rollback.jobs.record?.needs, undefined)
  assert.equal(rollback.jobs.edge?.needs, 'record')
  assert.deepEqual(rollback.jobs.rollback?.needs, ['record', 'edge'])
})

test('a nota, a Release e a imagem nascem em máquinas novas do GitHub, e o resto roda no runner do servidor', () => {
  const hosted = ['version', 'release', 'image', 'apps', 'apps-release']
  for (const name of hosted) assert.equal(publish.jobs[name]?.['runs-on'], 'ubuntu-24.04', name)
  assert.equal(builderTemplate.jobs.template?.['runs-on'], 'ubuntu-24.04')
  const server = [...Object.entries(publish.jobs), ...Object.entries(rollback.jobs)].filter(
    ([name]) => ![...hosted, 'suite', 'template', 'aws-platform'].includes(name),
  )
  for (const [name, job] of server) assert.deepEqual(job['runs-on'], ['self-hosted', 'hub'], name)
})

test('cada trabalho do Publish e da publicação do teste usa o commit que o gancho conferiu', () => {
  const checkouts = [publish, publishTeste, builderTemplate, awsPlatform]
    .flatMap((file) => Object.values(file.jobs))
    .flatMap((job) => job.steps ?? [])
    .filter((step) => step.uses?.startsWith('actions/checkout@'))
  assert.equal(checkouts.length, 9)
  for (const step of checkouts) assert.equal(step.with?.ref, SHA)
})

test('a volta da borda recusa uma versão fora de main antes do npm ci e do token', () => {
  const steps = rollback.jobs.edge?.steps ?? []
  const tag = steps.findIndex((step) => step.with?.ref === VERSION)
  assert.equal(steps[tag]?.with?.['fetch-depth'], 0)
  const check = steps.findIndex((step) =>
    /^\s*if ! git merge-base --is-ancestor HEAD origin\/main; then\n\s*echo .*\n\s*exit 1\n/m.test(
      step.run ?? '',
    ),
  )
  const install = steps.findIndex(
    (step) => step.uses === './tooling/.github/actions/install' || step.run === 'npm ci',
  )
  const publishEdge = steps.findIndex((step) => step.run === 'tooling/infra/publish-edge.sh')
  assert.ok(tag >= 0 && install >= 0 && publishEdge >= 0)
  assert.ok(tag < check && check < install && install < publishEdge, `${tag} ${check} ${install}`)
})

test('a volta lê o registro do servidor antes do deploy, sem perguntar à GHCR', () => {
  const record = rollback.jobs.record
  const find = record?.steps.find((step) => step.run?.includes('infra/releases.sh find "$VERSION"'))
  assert.ok(find, 'the record job finds no record')
  assert.equal(
    record?.outputs?.reference,
    ['${{', 'steps.reference.outputs.reference', '}}'].join(' '),
  )
  const deploy = rollback.jobs.rollback?.steps.find(
    (step) => step.run === 'infra/deploy.sh "$REFERENCE" "$TEMPLATE"',
  )
  assert.equal(deploy?.env?.REFERENCE, RECORDED)
  assert.equal(deploy?.env?.TEMPLATE, RECORDED_TEMPLATE)
  assert.equal(
    record?.outputs?.template,
    ['${{', 'steps.reference.outputs.template', '}}'].join(' '),
  )
  assert.match(find?.run ?? '', /read -r reference template <<< "\$found"/)
  for (const job of Object.values(rollback.jobs))
    for (const step of job.steps) assert.doesNotMatch(step.run ?? '', /imagetools/)
})

test('o Publish sobe e registra o digest com o template do mesmo commit, o registro depois do deploy', () => {
  const steps = publish.jobs.deploy?.steps ?? []
  const deploy = steps.findIndex((step) => step.run === 'infra/deploy.sh "$REFERENCE" "$TEMPLATE"')
  const record = steps.findIndex(
    (step) => step.run === 'infra/releases.sh record "$VERSION" "$REFERENCE" "$TEMPLATE"',
  )
  assert.ok(deploy >= 0 && record > deploy, `${deploy} ${record}`)
  for (const at of [deploy, record]) assert.equal(steps[at]?.env?.TEMPLATE, BUILT_TEMPLATE)
})

test('o template nasce do commit do merge numa máquina nova do GitHub, depois da imagem', () => {
  for (const { jobs } of [publish, publishTeste]) {
    assert.equal(jobs.template?.needs, 'image')
    assert.equal(jobs.template?.uses, './.github/workflows/builder-template.yml')
  }
  const job = builderTemplate.jobs.template
  assert.equal(job?.['runs-on'], 'ubuntu-24.04')
  assert.deepEqual(job?.permissions, { contents: 'read' })
  assert.equal(job?.outputs?.template, ['${{', 'steps.build.outputs.template', '}}'].join(' '))
  const build = job?.steps.find((step) => step.id === 'build')
  assert.match(build?.run ?? '', /node packages\/agents\/src\/e2b\/build-template\.ts/)
  assert.match(build?.run ?? '', /\^HUB_E2B_TEMPLATE=\(conexus-builder:\[0-9a-f\]\{7,40\}\)\$/)
})

test('a chave da E2B vem só do segredo do GitHub e só ao passo do build, nunca ecoada', () => {
  const key = ['${{', 'secrets.E2B_API_KEY', '}}'].join(' ')
  for (const { jobs } of [publish, publishTeste])
    assert.deepEqual(jobs.template?.secrets, { E2B_API_KEY: key })
  const files = { publish, publishTeste, builderTemplate, rollback, ci }
  for (const [file, workflow] of Object.entries(files)) {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      for (const step of job.steps ?? []) {
        const holds = JSON.stringify(step).includes('E2B_API_KEY')
        const isBuild = file === 'builderTemplate' && name === 'template' && step.id === 'build'
        assert.equal(holds, isBuild, `${file}: ${name}: ${step.id ?? step.name ?? step.uses}`)
      }
    }
  }
  const build = builderTemplate.jobs.template?.steps.find((step) => step.id === 'build')
  assert.deepEqual(build?.env, { E2B_API_KEY: key })
  assert.doesNotMatch(build?.run ?? '', /E2B_API_KEY/)
})

const CONNECTOR_APPS = ['${{', 'secrets.HUB_CONNECTOR_APPS', '}}'].join(' ')

test('os deploys de publicação e de reinício passam o segredo das chaves dos conectores', () => {
  const production = publish.jobs.deploy?.steps.find(
    (step) => step.run === 'infra/deploy.sh "$REFERENCE" "$TEMPLATE"',
  )
  assert.equal(production?.env?.CONEXUS_ENV, 'production')
  assert.equal(production?.env?.HUB_CONNECTOR_APPS, CONNECTOR_APPS)
  const restart = workflow('restart.yml').jobs.restart?.steps.find((step) =>
    step.run?.includes('infra/deploy.sh'),
  )
  assert.equal(restart?.env?.HUB_CONNECTOR_APPS, CONNECTOR_APPS)
})

test('reiniciar o Hub mantém o template no ar, ou experimenta o que a pessoa der', () => {
  const restart = workflow('restart.yml')
  const step = restart.jobs.restart?.steps.find((step) => step.run?.includes('infra/deploy.sh'))
  assert.equal(step?.run, 'infra/deploy.sh --restart "$TEMPLATE"')
  assert.equal(step?.env?.TEMPLATE, ['${{', 'inputs.template', '}}'].join(' '))
})

test('a CI roda em máquinas do GitHub e não usa segredo, porque um pull request de fora a dispara', () => {
  for (const [name, job] of Object.entries(ci.jobs))
    assert.equal(job['runs-on'], 'ubuntu-24.04', name)
  assert.doesNotMatch(text('ci.yml'), /\bsecrets\b/)
})

test('o agregador espera todos os trabalhos de código da CI', () => {
  const others = Object.keys(ci.jobs).filter((name) => !['ci', 'flaky'].includes(name))
  assert.deepEqual([ci.jobs.ci?.needs].flat().toSorted(), others.toSorted())
  const results = ci.jobs.ci?.steps[0]?.env?.RESULTS ?? ''
  for (const name of others) assert.ok(results.includes(`needs.${name}.result`), name)
  const types = ['opened', 'synchronize', 'reopened', 'ready_for_review']
  assert.deepEqual(ci.on.pull_request, { types })
})

test('o processo é o check exigido de fluxo próprio, com o portão do método', () => {
  const processo = workflow('processo.yml')
  const types = ['opened', 'edited', 'synchronize', 'reopened', 'ready_for_review']
  assert.deepEqual(processo.on.pull_request, { types })
  assert.deepEqual(Object.keys(processo.jobs), ['processo'])
  assert.equal(processo.jobs.processo?.if, 'github.event.pull_request.draft == false')
  assert.equal(processo.jobs.processo?.needs, undefined)
  for (const name of readdirSync(FOLDER).filter((file) => file !== 'processo.yml'))
    assert.ok(!Object.keys(workflow(name).jobs).includes('processo'), name)
  const steps = processo.jobs.processo?.steps ?? []
  const runs = steps.map((step) => step.run ?? '').join('\n')
  assert.match(runs, /^node scripts\/check-method-freeze\.ts --base "\$BASE"$/m)
  assert.doesNotMatch(runs, /p?npm (ci|install|run)|\$\{\{/)
  const code = Object.values(ci.jobs)
    .flatMap((job) => job.steps.map((step) => step.run ?? ''))
    .join('\n')
  assert.doesNotMatch(code, /method-freeze\b/)
})

test('um push novo substitui a execução velha do CI, e uma execução do processo no main nunca é substituída', () => {
  assert.equal(parse(text('ci.yml')).concurrency['cancel-in-progress'], true)
  const concurrency = parse(text('processo.yml')).concurrency
  assert.match(concurrency['cancel-in-progress'], /github\.ref != 'refs\/heads\/main'/)
  assert.equal(
    concurrency.group,
    `processo-\${{ github.ref }}\${{ github.ref == 'refs/heads/main' && format('-{0}', github.sha) || '' }}`,
  )
})

/** The jobs that run a suite with a second run. */
const SUITES = ['check', 'server', 'web', 'web-sweep', 'web-unit', 'packages', 'e2e']

test('só o job flaky escreve issues, e nenhum job de teste leva token nem permissão de escrita', () => {
  const writers = Object.entries(ci.jobs).filter(([, job]) => job.permissions?.issues === 'write')
  assert.deepEqual(
    writers.map(([name]) => name),
    ['flaky'],
  )
  const flaky = ci.jobs.flaky
  assert.deepEqual(flaky?.permissions, { contents: 'read', issues: 'write' })
  assert.deepEqual([flaky?.needs].flat().toSorted(), SUITES.toSorted())
  assert.match(flaky?.if ?? '', /join\(needs\.\*\.outputs\.flaky, ''\) != ''/)
  const runs = flaky?.steps.map((step) => step.run ?? '').join('\n') ?? ''
  assert.doesNotMatch(runs, /p?npm\b[^\n]*\b(test|e2e)/)
  assert.match(runs, /node scripts\/flaky-issues\.ts flaky-records/)
  const install = flaky?.steps.find((step) => step.uses === './.github/actions/install')
  assert.equal(install?.with?.['ignore-scripts'], 'true')
  const download = flaky?.steps.find((step) => step.uses?.startsWith('actions/download-artifact@'))
  assert.equal(download?.with?.['merge-multiple'], undefined)
  // `check` hands its read-only token to zizmor's own step, before it runs the scripts' tests; a
  // step's environment does not reach a later one. No step from the tests on names the token.
  for (const name of SUITES) {
    const job = ci.jobs[name]
    const first = job?.steps.findIndex((step) => step.env?.CONEXUS_FLAKY_FILE !== undefined) ?? -1
    assert.ok(first >= 0, name)
    const from = { ...job, steps: job?.steps.slice(first) }
    assert.ok(!JSON.stringify(from).includes('github.token'), name)
  }
})

test('cada job de teste com segunda rodada sobe os registros dos instáveis, mesmo depois de falhar', () => {
  for (const name of SUITES) {
    const steps = ci.jobs[name]?.steps ?? []
    const run = steps.find((step) => step.env?.CONEXUS_FLAKY_FILE !== undefined)
    assert.ok(run, name)
    const upload = steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'))
    assert.match(String(upload?.with?.name), /^flaky-/, name)
    assert.equal(upload?.if, '${{ !cancelled() }}', name)
    // The job's output is what starts `flaky`: without it a record never reaches its issue.
    assert.equal(upload?.id, 'flaky', name)
    assert.equal(ci.jobs[name]?.outputs?.flaky, '${{ steps.flaky.outputs.artifact-id }}', name)
  }
})

test('o test:unit do web roda antes do envio dos registros, com o arquivo dos instáveis', () => {
  const steps = ci.jobs['web-unit']?.steps ?? []
  const unit = steps.findIndex((step) => step.run === 'pnpm --filter @conexus/web run test:unit')
  const upload = steps.findIndex((step) => step.uses?.startsWith('actions/upload-artifact@'))
  assert.ok(unit >= 0 && unit < upload)
  assert.ok(steps[unit]?.env?.CONEXUS_FLAKY_FILE)
})

test('a ação de instalação pula os scripts de ciclo de vida só quando o job pede, e instala com eles nos outros', () => {
  const action = parse(readFileSync(resolve(FOLDER, '../actions/install/action.yml'), 'utf8'))
  const step = action.runs.steps.find((step: Step) => step.run?.includes('pnpm install'))
  assert.equal(action.inputs['ignore-scripts'].default, 'false')
  assert.match(
    step.run,
    /= true \]; then pnpm install --frozen-lockfile --ignore-scripts; else pnpm install --frozen-lockfile; fi/,
  )
  assert.equal(step.env.IGNORE_SCRIPTS, ['${{', 'inputs.ignore-scripts', '}}'].join(' '))
  for (const [name, job] of Object.entries(ci.jobs)) {
    const asks = job.steps.some((step) => step.with?.['ignore-scripts'] !== undefined)
    assert.equal(asks, name === 'flaky', name)
  }
})
