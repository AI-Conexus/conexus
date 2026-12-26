import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import {
  SHUTDOWN_DEADLINE_MS,
  SHUTDOWN_GRACE_MS,
  TURN_SETTLE_MS,
} from '../apps/server/src/platform/lifecycle.ts'

const INFRA = resolve(import.meta.dirname, '../infra')

/**
 * The project Compose itself reads for an environment, every profile in; it asks no engine. The last
 * file, from stdin, drops the hub.env, which only the server has: Compose 2.38.2 opens it even with
 * `--no-env-resolution`.
 */
function project(environment: string) {
  const command = `source ./environment.sh && "\${compose[@]}" --file - --profile "*" config`
  const run = spawnSync('bash', ['-c', command], {
    cwd: INFRA,
    encoding: 'utf8',
    input: 'services: { hub: { env_file: !reset [] } }',
    env: {
      PATH: process.env.PATH,
      CONEXUS_ENV: environment,
      HUB_IMAGE: 'hub@sha256:new',
      HUB_E2B_TEMPLATE: 'conexus-builder:1111111',
    },
  })
  assert.equal(run.status, 0, run.stderr)
  return { text: run.stdout, compose: parse(run.stdout) }
}

// What differs between the two installations, beside the root of their files.
const INSTALLATIONS = {
  production: {
    name: 'conexus',
    root: '/etc/conexus',
    environment: {
      HUB_PUBLIC_ORIGIN: 'https://hub.conexus.fun',
      HUB_APPS_NAMESPACE: 'conexus-apps',
      HUB_APPS_DOMAIN: 'conexusapp.tech',
      HUB_TOOLS_ORIGIN: 'https://tools.conexusapp.tech',
    },
  },
  teste: {
    name: 'conexus-teste',
    root: '/etc/conexus-teste',
    environment: {
      HUB_PUBLIC_ORIGIN: 'https://teste.conexus.fun',
      HUB_APPS_NAMESPACE: 'conexus-apps-test-hub',
      HUB_APPS_DOMAIN: 'apps.invalid',
      HUB_TOOLS_ORIGIN: 'https://tools-test-hub.conexusapp.tech',
    },
  },
}

for (const [environment, expected] of Object.entries(INSTALLATIONS)) {
  test(`with ${environment}, Compose is the project ${expected.name}, and every secret comes from ${expected.root}`, () => {
    const { text, compose } = project(environment)
    assert.equal(compose.name, expected.name)
    for (const [name, value] of Object.entries(expected.environment))
      assert.equal(compose.services.hub.environment[name], value)
    const secrets = Object.entries<{ file: string }>(compose.secrets)
    assert.equal(secrets.length, 16)
    for (const [name, { file }] of secrets) assert.equal(file, `${expected.root}/secrets/${name}`)
    if (environment === 'teste') assert.doesNotMatch(text, /\/etc\/conexus\//)
  })
}

// The spec of #1641: both Hubs share one server, and the test one cannot take the memory production
// needs.
test('the test Hub has 1536 MiB, no swap beyond it and a heap of 1024; production has no limit', () => {
  const limits = ['production', 'teste'].map((environment) => {
    const { hub } = project(environment).compose.services
    return [hub.mem_limit, hub.memswap_limit, hub.command ?? undefined]
  })
  assert.deepEqual(limits, [
    [undefined, undefined, undefined],
    [
      '1610612736',
      '1610612736',
      [
        'node',
        '--max-old-space-size=1024',
        '--import',
        './apps/server/src/tracing-register.ts',
        'apps/server/src/main.ts',
      ],
    ],
  ])
})

test('hub.env comes from the root of the environment, and compose.teste.yaml names no other (0087)', () => {
  const files = ['compose.yaml', 'compose.teste.yaml'].map(
    (file) => parse(readFileSync(join(INFRA, file), 'utf8')).services.hub.env_file,
  )
  assert.deepEqual(files, [['$', '{CONEXUS_ETC:-/etc/conexus}/hub.env'].join(''), undefined])
})

test('a imagem do Hub traz o git e a pasta dos repositórios é um volume do usuário do Hub (0051)', () => {
  const dockerfile = readFileSync(join(INFRA, 'hub.Dockerfile'), 'utf8')
  const last = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '))
  assert.match(last, /apt-get install[^\n]*\bgit\b/)
  assert.match(
    last,
    /mkdir -p \/var\/lib\/conexus\/git && chown node:node \/var\/lib\/conexus\/git/,
  )
  const compose = parse(readFileSync(join(INFRA, 'compose.yaml'), 'utf8'))
  assert.deepEqual(compose.services.hub.volumes, ['hub_git:/var/lib/conexus/git'])
  assert.ok('hub_git' in compose.volumes)
  assert.equal(compose.services.hub.environment.HUB_GIT_ROOT, '/var/lib/conexus/git')
  assert.equal(
    compose.services.hub.environment.HUB_GIT_COPY_KEY_FILE,
    '/run/secrets/hub_git_copy_key',
  )
  assert.ok(compose.services.hub.secrets.includes('hub_git_copy_key'))
  assert.equal(
    compose.services.hub.environment.HUB_E2B_API_KEY_FILE,
    '/run/secrets/hub_e2b_api_key',
  )
  assert.ok(compose.services.hub.secrets.includes('hub_e2b_api_key'))
  assert.equal(
    compose.services.hub.environment.HUB_CONNECTOR_APPS_FILE,
    '/run/secrets/hub_connector_apps',
  )
  assert.ok(compose.services.hub.secrets.includes('hub_connector_apps'))
  for (const half of ['id', 'secret']) {
    const name = `hub_tools_access_client_${half}`
    assert.equal(
      compose.services.hub.environment[`HUB_TOOLS_ACCESS_CLIENT_${half.toUpperCase()}_FILE`],
      `/run/secrets/${name}`,
    )
    assert.ok(compose.services.hub.secrets.includes(name))
  }
  // The template comes beside the image from deploy.sh, never fixed here nor read from hub.env.
  assert.equal(
    compose.services.hub.environment.HUB_E2B_TEMPLATE,
    ['$', "{HUB_E2B_TEMPLATE:?HUB_E2B_TEMPLATE must name the Builder's template}"].join(''),
  )
})

test('o tempo de parada cobre a espera: o prazo do fim do Hub, a espera das respostas mais o fecho, cabe nele (E1)', () => {
  const compose = parse(readFileSync(join(INFRA, 'compose.yaml'), 'utf8'))
  const grace = /^(\d+)s$/.exec(compose.services.hub.stop_grace_period)
  assert.ok(grace, compose.services.hub.stop_grace_period)
  assert.equal(SHUTDOWN_GRACE_MS, TURN_SETTLE_MS + SHUTDOWN_DEADLINE_MS)
  assert.ok(Number(grace[1]) * 1000 > SHUTDOWN_GRACE_MS)
})

test('o log de cada serviço gira: json-file, dez megabytes, cinco arquivos (S42)', () => {
  const compose = parse(readFileSync(join(INFRA, 'compose.yaml'), 'utf8'))
  for (const [name, service] of Object.entries<{ logging?: unknown }>(compose.services)) {
    assert.deepEqual(
      service.logging,
      { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '5' } },
      name,
    )
  }
})
