import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { deploy } from './deploy-harness.ts'

const TOKEN = 'token-sentinela-7c1'
const VARIABLES = {
  HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID: 'conta',
  HUB_CLOUDFLARE_BRIDGES_ZONE_ID: 'zona',
  HUB_CLOUDFLARE_BRIDGES_DOMAIN: 'exemplo.test',
}
const RUNNING = Object.entries(VARIABLES)
  .map(([name, value]) => `${name}=${value}`)
  .join('\n')
const SAME = {
  running: 'hub@sha256:same',
  runningTemplate: 'conexus-builder:1111111',
}

test('HUB_CLOUDFLARE_BRIDGES_TOKEN do ambiente vira o arquivo, 0400, do uid 1000, antes de conferir os segredos', () => {
  const { run, log, secrets } = deploy('hub@sha256:new', {
    bridges: { ...VARIABLES, HUB_CLOUDFLARE_BRIDGES_TOKEN: TOKEN },
  })
  assert.equal(run.status, 0, run.stderr)
  const file = `${secrets}/hub_cloudflare_bridges_token`
  assert.equal(readFileSync(file, 'utf8'), TOKEN, 'exactly the secret, no added newline')
  assert.equal(statSync(file).mode & 0o777, 0o400)
  assert.deepEqual(readdirSync(secrets), ['hub_cloudflare_bridges_token'])
  assert.match(log.join('\n'), /chown 1000:1000/)
  const checked = log.findIndex((call) => call.includes('secrets/hub_cloudflare_bridges_token,'))
  assert.ok(checked > log.findIndex((call) => call.includes('--user 0 ')))
  const said = [log.join('\n'), run.stdout, run.stderr].join()
  assert.ok(!said.includes(TOKEN), 'the value never reaches a docker argument or the log')
})

test('sem o segredo o arquivo do servidor fica igual; em branco é recusado e o Hub não sobe', () => {
  const absent = deploy('hub@sha256:new', { existingBridgesToken: 'antigo' })
  assert.equal(absent.run.status, 0, absent.run.stderr)
  const kept = readFileSync(`${absent.secrets}/hub_cloudflare_bridges_token`, 'utf8')
  assert.equal(kept, 'antigo')
  const blank = deploy('hub@sha256:new', {
    bridges: { HUB_CLOUDFLARE_BRIDGES_TOKEN: ' \n ' },
    existingBridgesToken: 'antigo',
  })
  assert.equal(blank.run.status, 1)
  assert.match(blank.run.stderr, /HUB_CLOUDFLARE_BRIDGES_TOKEN is blank/)
  assert.equal(readFileSync(`${blank.secrets}/hub_cloudflare_bridges_token`, 'utf8'), 'antigo')
  assert.equal(blank.count(' up '), 0)
})

test('as três variáveis juntam o overlay das pontes; sem elas o compose é o de antes', () => {
  const without = deploy('hub@sha256:new')
  assert.equal(without.count('compose.bridges.yaml'), 0)
  assert.equal(without.count('hub_cloudflare_bridges_token'), 0)
  const bridged = deploy('hub@sha256:new', { bridges: VARIABLES })
  assert.equal(bridged.run.status, 0, bridged.run.stderr)
  assert.ok(bridged.count('--file compose.bridges.yaml up ') > 0)
  const missing = deploy('hub@sha256:new', {
    bridges: VARIABLES,
    missingSecret: 'hub_cloudflare_bridges_token',
  })
  assert.equal(missing.run.status, 1)
  assert.equal(missing.count(' up '), 0)
})

test('só parte das variáveis é recusada antes de qualquer chamada ao Docker', () => {
  const { run, log } = deploy('hub@sha256:new', {
    bridges: { HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID: 'conta' },
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /or none/)
  assert.deepEqual(log, [])
})

test('com a mesma imagem, um token ou uma variável que mudou recria o Hub; iguais, não', () => {
  const token = deploy('hub@sha256:same', {
    ...SAME,
    runningEnv: RUNNING,
    bridges: { ...VARIABLES, HUB_CLOUDFLARE_BRIDGES_TOKEN: TOKEN },
    existingBridgesToken: 'antigo',
  })
  assert.equal(token.run.status, 0, token.run.stderr)
  assert.equal(token.count('--force-recreate'), 1)
  const variable = deploy('hub@sha256:same', { ...SAME, bridges: VARIABLES })
  assert.equal(variable.run.status, 0, variable.run.stderr)
  assert.equal(variable.count('--force-recreate'), 1)
  const same = deploy('hub@sha256:same', {
    ...SAME,
    runningEnv: RUNNING,
    bridges: { ...VARIABLES, HUB_CLOUDFLARE_BRIDGES_TOKEN: TOKEN },
    existingBridgesToken: TOKEN,
  })
  assert.equal(same.run.status, 0, same.run.stderr)
  assert.equal(same.count(' up '), 0)
})
