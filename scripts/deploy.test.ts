import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { MachineTemplate } from '@conexus/agents/e2b'
import { deploy, NEW_TEMPLATE, OLD_TEMPLATE, SECRETS } from './deploy-harness.ts'

test('uma imagem com o rótulo roda migrate uma vez e só depois sobe o Hub', () => {
  const { run, log, count } = deploy('hub@sha256:new', { running: 'hub@sha256:old' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count('run --rm migrate'), 1)
  assert.ok(
    log.findIndex((call) => call.includes('run --rm migrate')) <
      log.findIndex((call) => call.includes(' up ')),
  )
  assert.match(run.stdout, /live: hub@sha256:new/)
})

test('uma imagem sem o rótulo pula migrate', () => {
  const { run, count } = deploy('hub@sha256:new', { labeled: false })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count('run --rm migrate'), 0)
  assert.equal(count(' up '), 1)
})

test('migrate que falha termina vermelho e não sobe o Hub', () => {
  const { run, count } = deploy('hub@sha256:new', { migrateStatus: 1 })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /migration failed/)
  assert.equal(count(' up '), 0)
})

test('migrate que diz 75 é repetido, e passando na terceira tentativa o Hub sobe', () => {
  const { run, count } = deploy('hub@sha256:new', { migrateSequence: '75 75 0' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count('run --rm migrate'), 3)
  assert.equal(count(' up '), 1)
})

test('migrate que diz 75 três vezes termina vermelho e não sobe o Hub', () => {
  const { run, count } = deploy('hub@sha256:new', { migrateSequence: '75' })
  assert.equal(run.status, 1)
  assert.equal(count('run --rm migrate'), 3)
  assert.match(run.stderr, /migration failed/)
  assert.equal(count(' up '), 0)
})

test('migrate que falha por outro motivo não é repetido', () => {
  const { run, count } = deploy('hub@sha256:new', { migrateSequence: '1 0' })
  assert.equal(run.status, 1)
  assert.equal(count('run --rm migrate'), 1)
})

test('a imagem que já roda com o mesmo template não muda nada', () => {
  const { run, count } = deploy('hub@sha256:same', {
    running: 'hub@sha256:same',
    runningTemplate: NEW_TEMPLATE,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count('run --rm migrate'), 0)
  assert.equal(count(' up '), 0)
})

test('--restart migra a imagem em uso e recria o Hub', () => {
  const { run, log, count } = deploy('--restart', { running: 'hub@sha256:old' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count('run --rm migrate'), 1)
  assert.ok(
    log.some((call) => call.includes('--force-recreate') && call.includes('hub@sha256:old')),
  )
  assert.match(run.stdout, /restarted: hub@sha256:old/)
})

test('reseal roda depois de migrate e antes de subir o Hub, no deploy e no --restart', () => {
  for (const argument of ['hub@sha256:new', '--restart']) {
    const { run, log, count } = deploy(argument, { running: 'hub@sha256:old' })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(count('main.ts reseal'), 1)
    function at(text: string) {
      return log.findIndex((call) => call.includes(text))
    }
    assert.ok(at('run --rm migrate') < at('main.ts reseal'))
    assert.ok(at('main.ts reseal') < at(' up '))
  }
})

test('uma imagem de antes da etapa 11, sem o rótulo, pula reseal: Voltar atrás para ela sobe', () => {
  for (const argument of ['hub@sha256:old', '--restart']) {
    const { run, count } = deploy(argument, { running: 'hub@sha256:new', resealLabeled: false })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(count('main.ts reseal'), 0)
    assert.equal(count(' up '), 1)
    assert.match(run.stdout, /no reseal in: hub@sha256:(old|new)/)
  }
})

test('reseal que falha termina vermelho e não sobe o Hub', () => {
  const { run, count } = deploy('hub@sha256:new', { resealStatus: 1 })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /reseal failed: hub@sha256:new/)
  assert.equal(count(' up '), 0)
})

test('--restart sem Hub rodando termina vermelho', () => {
  const { run, count } = deploy('--restart')
  assert.equal(run.status, 1)
  assert.match(run.stderr, /no Hub is running/)
  assert.equal(count(' up '), 0)
})

test('--restart cujo Hub não fica saudável diz como voltar atrás', () => {
  const { run } = deploy('--restart', { running: 'hub@sha256:old', upStatus: 1 })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /not healthy after the restart/)
  assert.match(run.stderr, /Voltar atrás/)
})

for (const secret of SECRETS) {
  test(`sem ${secret} recusa antes de migrate e não sobe o Hub`, () => {
    const { run, count } = deploy('hub@sha256:new', {
      running: 'hub@sha256:old',
      missingSecret: secret,
    })
    assert.equal(run.status, 1)
    assert.match(run.stderr, new RegExp(`missing secret: ${secret}`))
    assert.equal(count('run --rm migrate'), 0)
    assert.equal(count(' up '), 0)
  })

  test(`--restart sem ${secret} recusa e não recria o Hub`, () => {
    const { run, count } = deploy('--restart', { running: 'hub@sha256:old', missingSecret: secret })
    assert.equal(run.status, 1)
    assert.match(run.stderr, new RegExp(`missing secret: ${secret}`))
    assert.equal(count(' up '), 0)
  })
}

test('os segredos são conferidos na imagem nova, sem rede, como o usuário do Hub', () => {
  const { run, log } = deploy('hub@sha256:new')
  assert.equal(run.status, 0, run.stderr)
  for (const secret of SECRETS) {
    assert.ok(
      log.includes(
        `run --rm --network none --user 1000 --mount type=bind,source=/etc/conexus/secrets/${secret},target=/run/check,readonly --entrypoint test hub@sha256:new -s /run/check [HUB_IMAGE=] [HUB_E2B_TEMPLATE=]`,
      ),
      log.join('\n'),
    )
  }
})

const AS_ROOT = process.getuid?.() === 0
for (const hubEnv of ['missing', 'unreadable'] as const) {
  for (const argument of ['hub@sha256:new', '--restart']) {
    test(`${argument} com hub.env ${hubEnv} recusa antes de qualquer chamada ao Docker`, {
      skip:
        hubEnv === 'unreadable' && AS_ROOT
          ? 'opt-in: root reads any file, so this case needs a user without root'
          : false,
    }, () => {
      const { run, log } = deploy(argument, { running: 'hub@sha256:old', hubEnv })
      assert.equal(run.status, 1)
      assert.match(run.stderr, /missing or unreadable hub\.env: .*hub\.env; write it first/)
      assert.deepEqual(log, [])
    })
  }
}

/** The template each call to Compose named, for the calls that hold `text`. */
function templatesOf(log: string[], text: string): string[] {
  return log
    .filter((call) => call.includes(text))
    .map((call) => /\[HUB_E2B_TEMPLATE=([^\]]*)\]$/.exec(call)?.[1] ?? '')
}

test('o Release sobe a imagem com o template do mesmo commit, e migrate lê o arquivo com ele', () => {
  const { run, log } = deploy('hub@sha256:new', { running: 'hub@sha256:old' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(templatesOf(log, ' up '), [NEW_TEMPLATE])
  assert.deepEqual(templatesOf(log, 'run --rm migrate'), [NEW_TEMPLATE])
  assert.match(run.stdout, new RegExp(`live: hub@sha256:new with ${NEW_TEMPLATE}`))
})

test('a mesma imagem com outro template sobe de novo', () => {
  const { run, log } = deploy('hub@sha256:same', { running: 'hub@sha256:same' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(templatesOf(log, ' up '), [NEW_TEMPLATE])
})

test('sem template, a volta a uma versão de antes do registro do template mantém o do Hub no ar', () => {
  for (const template of [null, '']) {
    const { run, log } = deploy('hub@sha256:old', { running: 'hub@sha256:new' }, template)
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(templatesOf(log, ' up '), [OLD_TEMPLATE])
  }
})

test('--restart mantém o template no ar, e com um template de candidato recria o Hub com ele', () => {
  const keep = deploy('--restart', { running: 'hub@sha256:old' })
  assert.equal(keep.run.status, 0, keep.run.stderr)
  assert.deepEqual(templatesOf(keep.log, '--force-recreate'), [OLD_TEMPLATE])
  const candidate = deploy('--restart', { running: 'hub@sha256:old' }, NEW_TEMPLATE)
  assert.equal(candidate.run.status, 0, candidate.run.stderr)
  assert.deepEqual(templatesOf(candidate.log, '--force-recreate'), [NEW_TEMPLATE])
  assert.match(candidate.run.stdout, new RegExp(`restarted: hub@sha256:old with ${NEW_TEMPLATE}`))
})

test('a imagem nova que não fica saudável volta à imagem e ao template de antes', () => {
  const { run, log } = deploy('hub@sha256:new', { running: 'hub@sha256:old', upStatus: 1 })
  assert.equal(run.status, 1)
  const ups = log.filter((call) => call.includes(' up '))
  assert.equal(ups.length, 2)
  assert.match(
    ups[1] ?? '',
    new RegExp(`\\[HUB_IMAGE=hub@sha256:old\\] \\[HUB_E2B_TEMPLATE=${OLD_TEMPLATE}\\]$`),
  )
})

test('sem template e sem Hub no ar recusa antes de migrate e não sobe nada', () => {
  const { run, count } = deploy('hub@sha256:new', {}, null)
  assert.equal(run.status, 1)
  assert.match(run.stderr, /no template/)
  assert.equal(count('run --rm migrate'), 0)
  assert.equal(count(' up '), 0)
})

test('deploy.sh aceita um template exatamente quando o Hub o aceita', () => {
  for (const value of [
    NEW_TEMPLATE,
    'conexus-builder:5a2ae2be',
    'conexus-builder',
    'conexus-builder:',
    'Conexus-builder:1111111',
    'conexus-builder:1111111:1111111',
    'conexus-builder:$(id)',
  ]) {
    const { run, count } = deploy('hub@sha256:new', { running: 'hub@sha256:old' }, value)
    const accepted = MachineTemplate.safeParse(value).success
    assert.equal(run.status === 0, accepted, `${value}: ${run.stderr}`)
    if (!accepted) {
      assert.match(run.stderr, /not a template name:tag/)
      assert.equal(count(' up '), 0)
    }
  }
})

test('o deploy no ar limpa as imagens sem uso há 48 h, depois de o Hub subir', () => {
  const { run, log, count } = deploy('hub@sha256:new', { running: 'hub@sha256:old' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(count('image prune'), 1)
  assert.ok(
    log.includes('image prune --all --force --filter until=48h [HUB_IMAGE=] [HUB_E2B_TEMPLATE=]'),
  )
  assert.ok(
    log.findIndex((call) => call.includes(' up ')) <
      log.findIndex((call) => call.includes('image prune')),
  )
  assert.match(run.stderr, /removing images unused for 48 h/)
})

test('a limpeza que falha não desfaz o deploy no ar e diz que falhou', () => {
  const { run } = deploy('hub@sha256:new', { pruneStatus: 1 })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /live: hub@sha256:new/)
  assert.match(run.stderr, /clean-up of old images failed; the deploy stands: hub@sha256:new/)
})

test('só o deploy que ficou no ar limpa: --restart, o que já roda, o que volta atrás e o que falha não', () => {
  const cases = [
    deploy('--restart', { running: 'hub@sha256:old' }),
    deploy('hub@sha256:same', { running: 'hub@sha256:same', runningTemplate: NEW_TEMPLATE }),
    deploy('hub@sha256:new', { running: 'hub@sha256:old', upStatus: 1 }),
    deploy('hub@sha256:new', { migrateStatus: 1 }),
  ]
  for (const { log } of cases) assert.equal(log.filter((c) => c.includes('image prune')).length, 0)
})

for (const environment of [null, '', 'staging']) {
  test(`CONEXUS_ENV ${environment === null ? 'ausente' : `"${environment}"`} recusa antes de qualquer chamada ao Docker`, () => {
    for (const argument of ['hub@sha256:new', '--restart']) {
      const { run, log } = deploy(argument, { running: 'hub@sha256:old', environment })
      assert.equal(run.status, 1)
      assert.equal(
        run.stderr,
        `unknown CONEXUS_ENV: ${environment ?? ''}; set production or teste\n`,
      )
      assert.deepEqual(log, [])
    }
  })
}

test('chamado como infra/deploy.sh da raiz do repositório, como os workflows chamam, acha o ambiente', () => {
  const { run } = deploy('hub@sha256:new', { fromRoot: true })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /live: hub@sha256:new/)
})

test('com teste, os segredos são os de /etc/conexus-teste, e o que falta é nomeado ali', () => {
  const { run, log } = deploy('hub@sha256:new', { environment: 'teste' })
  assert.equal(run.status, 0, run.stderr)
  for (const secret of SECRETS)
    assert.ok(
      log.some((call) => call.includes(`source=/etc/conexus-teste/secrets/${secret},`)),
      secret,
    )
  assert.doesNotMatch(log.join('\n'), /\/etc\/conexus\//)
  const missing = deploy('hub@sha256:new', { environment: 'teste', missingSecret: 'hub_seal_keys' })
  assert.equal(missing.run.status, 1)
  assert.match(
    missing.run.stderr,
    /missing secret: hub_seal_keys; write \/etc\/conexus-teste\/secrets\/hub_seal_keys first/,
  )
  assert.equal(missing.count(' up '), 0)
})

test('com teste, o hub.env procurado é o de /etc/conexus-teste', {
  skip: existsSync('/etc/conexus-teste/hub.env')
    ? 'opt-in: this machine holds a test installation, so its hub.env is not missing'
    : false,
}, () => {
  const { run, log } = deploy('hub@sha256:new', { environment: 'teste', hubEnv: 'default' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /missing or unreadable hub\.env: \/etc\/conexus-teste\/hub\.env;/)
  assert.deepEqual(log, [])
})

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
