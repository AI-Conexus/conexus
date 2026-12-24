import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { deploy } from './deploy-harness.ts'

const APPS = '{"gmail":{"clientId":"id-1","clientSecret":"secret-1"}}'
const OLD = '{"old":{"clientId":"a","clientSecret":"b"}}'

test('HUB_CONNECTOR_APPS do ambiente vira o arquivo, 0400, via Docker como root, antes de conferir os segredos', () => {
  for (const argument of ['hub@sha256:new', '--restart']) {
    const { run, log, secrets } = deploy(argument, {
      running: 'hub@sha256:old',
      connectorApps: APPS,
      existingConnectorApps: '{}',
    })
    assert.equal(run.status, 0, run.stderr)
    const file = `${secrets}/hub_connector_apps`
    assert.equal(readFileSync(file, 'utf8'), APPS, 'exactly the secret, no added newline')
    assert.equal(statSync(file).mode & 0o777, 0o400)
    assert.deepEqual(readdirSync(secrets), ['hub_connector_apps'])
    const write = log.findIndex((call) => call.includes('--user 0 '))
    assert.ok(write >= 0 && write < log.findIndex((call) => call.includes('--entrypoint test')))
    assert.match(log.slice(write).join('\n'), /chown 1000:1000/)
    assert.ok(!log.join('\n').includes('secret-1'), 'the value never reaches a docker argument')
    assert.ok(!run.stdout.includes('secret-1') && !run.stderr.includes('secret-1'))
  }
})

test('sem HUB_CONNECTOR_APPS, ou vazio, o arquivo do servidor fica igual e o log diz isso', () => {
  for (const connectorApps of [undefined, '']) {
    const { run, log, secrets } = deploy('hub@sha256:new', {
      connectorApps,
      existingConnectorApps: OLD,
    })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(readFileSync(`${secrets}/hub_connector_apps`, 'utf8'), OLD)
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

test('o mesmo par de imagem e template aplica o segredo que mudou e recria o Hub para lê-lo', () => {
  const { run, log, count, secrets } = deploy('hub@sha256:same', {
    running: 'hub@sha256:same',
    runningTemplate: 'conexus-builder:1111111',
    connectorApps: APPS,
    existingConnectorApps: OLD,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(readFileSync(`${secrets}/hub_connector_apps`, 'utf8'), APPS)
  assert.equal(count('--force-recreate'), 1)
  assert.ok(
    log.findIndex((call) => call.includes('--user 0 ')) <
      log.findIndex((call) => call.includes('--force-recreate')),
  )
})

test('o mesmo par com o segredo igual ao arquivo não recria nada', () => {
  const { run, count } = deploy('hub@sha256:same', {
    running: 'hub@sha256:same',
    runningTemplate: 'conexus-builder:1111111',
    connectorApps: APPS,
    existingConnectorApps: APPS,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count(' up '), 0)
  assert.match(run.stdout, /already running/)
})

test('a publicação seguinte recria o Hub que não chegou a ler o segredo gravado antes de uma falha', () => {
  const same = {
    running: 'hub@sha256:same',
    runningTemplate: 'conexus-builder:1111111',
    connectorApps: APPS,
  }
  const failed = deploy('hub@sha256:same', {
    ...same,
    existingConnectorApps: OLD,
    migrateStatus: 1,
  })
  assert.equal(failed.run.status, 1, failed.run.stderr)
  assert.equal(failed.count(' up '), 0)

  const next = deploy('hub@sha256:same', { ...same, secretsFrom: failed.secrets })

  assert.equal(next.run.status, 0, next.run.stderr)
  assert.equal(next.count('--force-recreate'), 1)
  assert.match(next.run.stdout, /restarted: hub@sha256:same/)
})

test('um segredo inválido deixa o último arquivo bom como está, nomeia o segredo e não sobe o Hub', () => {
  for (const bad of ['not json', '{"a":1}', '{"gmail":{"clientId":"x"}}', '[]']) {
    const { run, count, secrets } = deploy('hub@sha256:new', {
      running: 'hub@sha256:old',
      connectorApps: bad,
      existingConnectorApps: OLD,
    })
    assert.equal(run.status, 1, bad)
    assert.match(run.stderr, /HUB_CONNECTOR_APPS is not valid/)
    assert.ok(!run.stderr.includes(bad) || bad.length < 3, 'the message never quotes the value')
    assert.equal(readFileSync(`${secrets}/hub_connector_apps`, 'utf8'), OLD)
    assert.deepEqual(readdirSync(secrets), ['hub_connector_apps'], 'no temp file is left')
    assert.equal(count(' up '), 0)
    assert.equal(count('run --rm migrate'), 0)
  }
})

test('a escrita vai a um temporário na mesma pasta e é renomeada; um arquivo antigo nunca fica pela metade', () => {
  const { log } = deploy('hub@sha256:new', { connectorApps: APPS })
  const write = log.slice(log.findIndex((call) => call.includes('--user 0 '))).join('\n')
  assert.match(write, /tmp=\$dir\/\.hub_connector_apps\.tmp/)
  assert.match(write, /mv -f \$tmp \$dir\/hub_connector_apps/)
  assert.ok(write.indexOf('cat > $tmp') < write.indexOf('ConnectorApps.parse'))
  assert.ok(write.indexOf('ConnectorApps.parse') < write.indexOf('mv -f'))
})
