// Defect: an event nobody meant reaches the server's runner, or a job there deploys to an
// installation other than the one it names; a merge's publish to the test Hub reaches production's
// image, tags or Releases, or puts an older commit over a newer one.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

type Step = {
  uses?: string
  run?: string
  with?: Record<string, unknown>
  env?: Record<string, string>
}
type Job = {
  needs?: string | string[]
  'runs-on'?: unknown
  environment?: string
  permissions?: Record<string, string>
  uses?: string
  with?: Record<string, unknown>
  secrets?: Record<string, string>
  steps?: Step[]
}
type Workflow = {
  on: Record<string, unknown>
  permissions?: Record<string, string>
  concurrency?: unknown
  env?: Record<string, string>
  jobs: Record<string, Job>
}

const FOLDER = resolve(import.meta.dirname, '../.github/workflows')

function text(name: string): string {
  return readFileSync(resolve(FOLDER, name), 'utf8')
}

function workflow(name: string): Workflow {
  return parse(text(name))
}

const NOT_CODE = ['releases/note.md', 'docs/**', 'knowledge/**', '.agents/**', '*.md']
const PUSHES: Record<string, unknown> = {
  'publish.yml': { branches: ['main'], paths: ['releases/note.md'] },
  'publish-teste.yml': { branches: ['main'], 'paths-ignore': NOT_CODE },
}
const teste = workflow('publish-teste.yml')

/**
 * Only a GitHub-hosted machine is not the server: a label list, a group or a bare label may reach
 * it. A call of another workflow runs nowhere itself; that workflow's own jobs are read.
 */
function onServer(job: Job): boolean {
  if (job.uses !== undefined) return false
  const labels = job['runs-on']
  return !(typeof labels === 'string' && labels.startsWith('ubuntu-'))
}

test('só o push da nota, o do código no main e o disparo manual chegam ao runner do servidor', () => {
  const pushes: Record<string, unknown> = {}
  for (const name of readdirSync(FOLDER)) {
    assert.doesNotMatch(text(name), /github\.event\.release/, name)
    const file = workflow(name)
    assert.ok(!('release' in file.on), name)
    if (!Object.values(file.jobs).some(onServer)) continue
    for (const event of Object.keys(file.on))
      assert.ok(['push', 'workflow_dispatch'].includes(event), `${name}: ${event}`)
    if ('push' in file.on) pushes[name] = file.on.push
  }
  assert.deepEqual(pushes, PUSHES)
})

test('todo trabalho no runner do servidor passa pelo ambiente do GitHub da sua instalação, e o deploy.sh recebe o mesmo', () => {
  const deploys: string[] = []
  for (const name of readdirSync(FOLDER))
    for (const [id, job] of Object.entries(workflow(name).jobs)) {
      if (!onServer(job)) continue
      const expected = name === 'publish-teste.yml' ? 'teste' : 'production'
      assert.equal(job.environment, expected, `${name}: ${id}`)
      for (const step of job.steps ?? []) {
        if (!step.run?.includes('infra/deploy.sh')) continue
        assert.equal(step.env?.CONEXUS_ENV, expected, `${name}: ${id}`)
        deploys.push(name)
      }
    }
  assert.deepEqual(deploys, ['publish-teste.yml', 'publish.yml', 'restart.yml', 'rollback.yml'])
})

test('a publicação do teste não cria tag nem Release, e nenhum trabalho dela escreve no repositório', () => {
  assert.deepEqual(teste.permissions, { contents: 'read' })
  for (const [id, job] of Object.entries(teste.jobs))
    assert.ok([undefined, 'read'].includes(job.permissions?.contents), id)
  assert.doesNotMatch(text('publish-teste.yml'), /gh release|releases\.sh|git (tag|push)/)
})

test('a imagem do teste e a guarda de dez são de um pacote só do teste', () => {
  assert.deepEqual(teste.env, { IMAGE: 'ghcr.io/ai-conexus/conexus-hub-teste' })
  const steps = teste.jobs.image?.steps ?? []
  const build = steps.find((step) => step.uses?.startsWith('docker/build-push-action@'))
  assert.equal(build?.with?.tags, `\${{ env.IMAGE }}:\${{ github.sha }}`)
  const keep = steps.find((step) => step.uses?.startsWith('actions/delete-package-versions@'))
  assert.deepEqual(keep?.with, {
    'package-name': 'conexus-hub-teste',
    'package-type': 'container',
    'min-versions-to-keep': 10,
  })
})

test('o deploy do teste vem depois da imagem, do template e da plataforma do teste, um de cada vez', () => {
  assert.deepEqual(teste.concurrency, { group: 'hub-teste', 'cancel-in-progress': false })
  assert.deepEqual(teste.jobs.deploy?.needs, ['image', 'template', 'aws-platform'])
  const platform = teste.jobs['aws-platform']
  assert.equal(platform?.needs, 'image')
  assert.equal(platform?.uses, './.github/workflows/aws-platform.yml')
  assert.deepEqual(platform?.with, { environment: 'teste' })
})

// The run log is public, and GitHub masks only secrets in it.
test('the test platform receives the alarm e-mail and the server address as secrets, by name', () => {
  assert.deepEqual(teste.jobs['aws-platform']?.secrets, {
    AWS_ALARM_EMAIL: `\${{ secrets.AWS_ALARM_EMAIL }}`,
    HUB_SOURCE_IP: `\${{ secrets.HUB_SOURCE_IP }}`,
  })
})

test('the test deploy receives the image and the template of its own run', () => {
  const deploy = teste.jobs.deploy?.steps?.find(
    (step) => step.run === 'infra/deploy.sh "$REFERENCE" "$TEMPLATE"',
  )
  assert.deepEqual(deploy?.env, {
    CONEXUS_ENV: 'teste',
    REFERENCE: `\${{ needs.image.outputs.reference }}`,
    TEMPLATE: `\${{ needs.template.outputs.template }}`,
    HUB_CONNECTOR_APPS: `\${{ secrets.HUB_CONNECTOR_APPS }}`,
    HUB_CLOUDFLARE_BRIDGES_TOKEN: `\${{ secrets.HUB_CLOUDFLARE_BRIDGES_TOKEN }}`,
    HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID: `\${{ vars.HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID }}`,
    HUB_CLOUDFLARE_BRIDGES_ZONE_ID: `\${{ vars.HUB_CLOUDFLARE_BRIDGES_ZONE_ID }}`,
    HUB_CLOUDFLARE_BRIDGES_DOMAIN: `\${{ vars.HUB_CLOUDFLARE_BRIDGES_DOMAIN }}`,
  })
})

test('voltar atrás passa a configuração das pontes, ou o Hub volta sem elas', () => {
  const rollback = workflow('rollback.yml').jobs.rollback?.steps?.at(-1)
  for (const name of ['ACCOUNT_ID', 'ZONE_ID', 'DOMAIN'])
    assert.equal(
      rollback?.env?.[`HUB_CLOUDFLARE_BRIDGES_${name}`],
      `\${{ vars.HUB_CLOUDFLARE_BRIDGES_${name} }}`,
    )
  assert.equal(
    rollback?.env?.HUB_CLOUDFLARE_BRIDGES_TOKEN,
    `\${{ secrets.HUB_CLOUDFLARE_BRIDGES_TOKEN }}`,
  )
})

test('o deploy do teste recusa, antes do deploy.sh, um commit que já tem código mais novo no main', () => {
  const steps = teste.jobs.deploy?.steps ?? []
  assert.equal(steps[0]?.with?.['fetch-depth'], 0)
  const check = steps[1]?.run ?? ''
  const excluded = NOT_CODE.map((path) =>
    path === '*.md' ? "':(exclude,glob)*.md'" : `':(exclude)${path}'`,
  )
  assert.deepEqual(check.match(/':\(exclude[^']*'/g), excluded)
  // A failed `git log` inside a condition would read as "nothing newer"; alone it ends the step.
  assert.match(check, /^newer="\$\(git log --format=%H "\$GITHUB_SHA\.\.origin\/main" -- \. /m)
  assert.match(check, /^if \[ -n "\$newer" \]; then\n.*\n {2}exit 1\nfi$/m)
})
