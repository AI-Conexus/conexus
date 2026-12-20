import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { deploy } from './deploy-harness.ts'

const APPS = '{"gmail":{"clientId":"id-1","clientSecret":"secret-1"}}'

test('HUB_CONNECTOR_APPS do ambiente vira o arquivo, 0400, via Docker como root, antes de conferir os segredos', () => {
  for (const argument of ['hub@sha256:new', '--restart']) {
    const { run, log, secrets } = deploy(argument, {
      running: 'hub@sha256:old',
      connectorApps: APPS,
      existingConnectorApps: '{}',
    })
    assert.equal(run.status, 0, run.stderr)
    const file = `${secrets}/hub_connector_apps`
    assert.equal(readFileSync(file, 'utf8'), `${APPS}\n`)
    assert.equal(statSync(file).mode & 0o777, 0o400)
    assert.deepEqual(readdirSync(secrets), ['hub_connector_apps'])
    const write = log.findIndex((call) => call.includes('--user 0 '))
    assert.ok(write >= 0 && write < log.findIndex((call) => call.includes('--entrypoint test')))
    assert.match(log[write] ?? '', /chown 1000:1000/)
    assert.ok(!log.join('\n').includes('secret-1'), 'the value never reaches a docker argument')
    assert.ok(!run.stdout.includes('secret-1') && !run.stderr.includes('secret-1'))
  }
})

test('sem HUB_CONNECTOR_APPS, ou vazio, o arquivo do servidor fica igual e o log diz isso', () => {
  for (const connectorApps of [undefined, '']) {
    const { run, log, secrets } = deploy('hub@sha256:new', {
      connectorApps,
      existingConnectorApps: '{"old":{"clientId":"a","clientSecret":"b"}}',
    })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(
      readFileSync(`${secrets}/hub_connector_apps`, 'utf8'),
      '{"old":{"clientId":"a","clientSecret":"b"}}',
    )
    assert.ok(!log.some((call) => call.includes('--user 0 ')))
    assert.match(run.stderr, /HUB_CONNECTOR_APPS not set in this environment/)
  }
})

test('uma escrita que falha termina vermelho e não sobe o Hub', () => {
  const { run, count } = deploy('hub@sha256:new', {
    connectorApps: APPS,
    existingConnectorApps: '{}',
    secretsMissing: true,
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /could not write hub_connector_apps/)
  assert.equal(count(' up '), 0)
})
