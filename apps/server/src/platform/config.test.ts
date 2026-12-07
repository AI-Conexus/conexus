import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { templateName } from '@conexus/agents/e2b'
import { readConfig } from './config.ts'
import { serveEnvironment, unreachableDatabaseUrl } from './test-database.ts'

function refusal(env: Record<string, string | undefined>, variables: string) {
  assert.throws(
    () => readConfig('serve', env),
    (error: unknown) => {
      assert.equal(Reflect.get(Object(error), 'code'), 'CONFIG_INVALID')
      assert.equal(
        Reflect.get(Object(Reflect.get(Object(error), 'details')), 'variables'),
        variables,
      )
      return true
    },
  )
}

test('configuração: a chave, a organização e o endereço do Neon entram na leitura', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const config = readConfig('serve', env)
  assert.equal(config.neonApiUrl, 'http://127.0.0.1:9/api/v2')
  assert.equal(config.neonOrgId, 'org-test-0000')
  assert.equal(String(config.neonApiKey), '[NeonApiKey]')
})

test('configuração: sem a organização, o arquivo da chave ou o endereço, nomeia a variável', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  for (const name of ['HUB_NEON_API_URL', 'HUB_NEON_ORG_ID', 'HUB_NEON_API_KEY_FILE']) {
    refusal({ ...env, [name]: undefined }, name)
  }
})

test('configuração: o endereço do Neon fora desta máquina só vale em https', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  refusal({ ...env, HUB_NEON_API_URL: 'http://neon.example.test/api/v2' }, 'HUB_NEON_API_URL')
  assert.equal(
    readConfig('serve', { ...env, HUB_NEON_API_URL: 'https://neon.example.test/api/v2' })
      .neonApiUrl,
    'https://neon.example.test/api/v2',
  )
})

test('configuração: o arquivo da chave legível por outros ou vazio é recusado', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const path = env.HUB_NEON_API_KEY_FILE
  chmodSync(path, 0o644)
  refusal(env, 'HUB_NEON_API_KEY_FILE')
  chmodSync(path, 0o600)
  writeFileSync(path, '\n')
  refusal(env, 'HUB_NEON_API_KEY_FILE')
})

test('configuração: a chave dos logins dos apps só vale com 64 dígitos hexadecimais', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const path = env.HUB_APP_LOGIN_KEY_FILE
  for (const key of ['a1'.repeat(31), 'A1'.repeat(32), `${'a1'.repeat(31)}a\r1`]) {
    chmodSync(path, 0o600)
    writeFileSync(path, `${key}\n`)
    refusal(env, 'HUB_APP_LOGIN_KEY_FILE')
  }
  writeFileSync(path, `${'a1'.repeat(32)}\n`)
  assert.equal(String(readConfig('serve', env).appLoginKey), '[AppLoginKey]')
})

test('configuração: sem o arquivo das chaves do lacre, vazio, legível por outros ou fora de 32 bytes, não inicia', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  refusal({ ...env, HUB_SEAL_KEYS_FILE: undefined }, 'HUB_SEAL_KEYS_FILE')
  refusal({ ...env, HUB_SEAL_KEYS_FILE: `${env.HUB_SEAL_KEYS_FILE}-absent` }, 'HUB_SEAL_KEYS_FILE')
  const path = env.HUB_SEAL_KEYS_FILE
  chmodSync(path, 0o600)
  writeFileSync(path, '\n')
  refusal(env, 'HUB_SEAL_KEYS_FILE')
  writeFileSync(path, `k1:${randomBytes(16).toString('base64')}\n`)
  refusal(env, 'HUB_SEAL_KEYS_FILE')
  writeFileSync(path, `k1:${randomBytes(32).toString('base64')}\n`)
  chmodSync(path, 0o640)
  refusal(env, 'HUB_SEAL_KEYS_FILE')
  chmodSync(path, 0o600)
  assert.equal(readConfig('serve', env).sealKeys.sealingId, 'k1')
})

test('configuração: o arquivo do banco do Mastra ausente, vazio ou aberto a outros é recusado', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const path = env.HUB_MASTRA_DATABASE_URL_FILE
  refusal({ ...env, HUB_MASTRA_DATABASE_URL_FILE: undefined }, 'HUB_MASTRA_DATABASE_URL_FILE')
  chmodSync(path, 0o644)
  refusal(env, 'HUB_MASTRA_DATABASE_URL_FILE')
  chmodSync(path, 0o600)
  writeFileSync(path, '\n')
  refusal(env, 'HUB_MASTRA_DATABASE_URL_FILE')
})

test('configuração: a pasta dos repositórios, o bucket e a chave da cópia do Git entram na leitura', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const config = readConfig('serve', env)
  assert.equal(config.gitRoot, env.HUB_GIT_ROOT)
  assert.equal(config.gitCopyBucket, 'conexus-test-git')
  assert.equal(String(config.gitCopyKey), '[GitCopyKey]')
  assert.equal(config.gitCopyUrl, undefined)
  const double = readConfig('serve', { ...env, HUB_GIT_COPY_URL: 'http://127.0.0.1:9000' })
  assert.equal(double.gitCopyUrl, 'http://127.0.0.1:9000')
  refusal({ ...env, HUB_GIT_COPY_URL: 'http://bucket.example.com' }, 'HUB_GIT_COPY_URL')
})

test('configuração: sem a pasta, o bucket ou o arquivo da chave da cópia, ou com a chave de uma palavra só, nomeia a variável', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  for (const name of ['HUB_GIT_ROOT', 'HUB_GIT_COPY_BUCKET', 'HUB_GIT_COPY_KEY_FILE']) {
    refusal({ ...env, [name]: undefined }, name)
  }
  refusal({ ...env, HUB_GIT_ROOT: 'relativa/git' }, 'HUB_GIT_ROOT')
  chmodSync(env.HUB_GIT_COPY_KEY_FILE, 0o600)
  writeFileSync(env.HUB_GIT_COPY_KEY_FILE, 'so-uma-palavra\n')
  refusal(env, 'HUB_GIT_COPY_KEY_FILE')
})

test('configuração: a chave do E2B vem de arquivo e o molde nomeia a variável quando falta ou é inválido', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const config = readConfig('serve', env)
  assert.equal(String(config.e2bApiKey), '[E2bApiKey]')
  assert.equal(config.machineTemplate, 'conexus-builder:test')
  for (const name of ['HUB_E2B_API_KEY_FILE', 'HUB_E2B_TEMPLATE']) {
    refusal({ ...env, [name]: undefined }, name)
  }
  for (const value of [
    'Molde Com Espaço',
    'conexus-builder',
    'conexus-builder:',
    ':0b2d667',
    'conexus-builder:a:b',
  ]) {
    refusal({ ...env, HUB_E2B_TEMPLATE: value }, 'HUB_E2B_TEMPLATE')
  }
  // The line the Builder template build prints, as the how-to tells to write it.
  assert.equal(
    readConfig('serve', { ...env, HUB_E2B_TEMPLATE: templateName('0b2d667') }).machineTemplate,
    'conexus-builder:0b2d667',
  )
  chmodSync(env.HUB_E2B_API_KEY_FILE, 0o644)
  refusal(env, 'HUB_E2B_API_KEY_FILE')
  chmodSync(env.HUB_E2B_API_KEY_FILE, 0o600)
  writeFileSync(env.HUB_E2B_API_KEY_FILE, '\n')
  refusal(env, 'HUB_E2B_API_KEY_FILE')
})

test('configuração: a origem do dublê é só local', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  assert.equal(readConfig('serve', env).connectorOrigins, undefined)
  const doubles = readConfig('serve', {
    ...env,
    HUB_CONNECTOR_ORIGINS: 'sankhya=http://127.0.0.1:4180, outro=http://localhost:4181',
  })
  assert.deepEqual(
    doubles.connectorOrigins,
    new Map([
      ['sankhya', 'http://127.0.0.1:4180'],
      ['outro', 'http://localhost:4181'],
    ]),
  )
  const ipv6 = readConfig('serve', { ...env, HUB_CONNECTOR_ORIGINS: 'sankhya=http://[::1]:4180' })
  assert.equal(ipv6.connectorOrigins?.get('sankhya'), 'http://[::1]:4180')
  for (const value of [
    'sankhya=https://api.sankhya.com.br',
    'sankhya=http://api.sankhya.com.br:4180',
    'sankhya=http://127.0.0.1',
    'sankhya=http://127.0.0.1:4180/caminho',
    'sankhya=http://user@127.0.0.1:4180',
    'sankhya=http://10.0.0.1:4180',
    'Sankhya=http://127.0.0.1:4180',
    'sankhya',
  ])
    refusal({ ...env, HUB_CONNECTOR_ORIGINS: value }, 'HUB_CONNECTOR_ORIGINS')
})

function appsFile(t: TestContext, text: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'apps.json')
  writeFileSync(path, text, { mode: 0o600 })
  return path
}

test('configuração: as chaves dos apps', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  assert.equal(readConfig('serve', env).connectorApps, undefined)
  const app = { clientId: 'app-inventado', clientSecret: 'segredo-inventado' }
  const read = readConfig('serve', {
    ...env,
    HUB_CONNECTOR_APPS_FILE: appsFile(t, JSON.stringify({ 'mercado-livre': app })),
  }).connectorApps?.get('mercado-livre')
  assert.equal(read?.clientId, app.clientId)
  assert.equal(read?.clientSecret.reveal(), app.clientSecret)
  assert.equal(JSON.stringify(read).includes(app.clientSecret), false)
  const none = readConfig('serve', { ...env, HUB_CONNECTOR_APPS_FILE: appsFile(t, '{}') })
  assert.equal(none.connectorApps?.size, 0)
  for (const text of [
    '',
    'não é JSON',
    JSON.stringify({ 'mercado-livre': { ...app, extra: 'x' } }),
    JSON.stringify({ 'mercado-livre': { ...app, clientSecret: '' } }),
    JSON.stringify({ 'Mercado Livre': app }),
  ])
    refusal({ ...env, HUB_CONNECTOR_APPS_FILE: appsFile(t, text) }, 'HUB_CONNECTOR_APPS_FILE')
  refusal(
    { ...env, HUB_CONNECTOR_APPS_FILE: `${appsFile(t, '{}')}-ausente` },
    'HUB_CONNECTOR_APPS_FILE',
  )
})

// Each refusal of the program's start-up reading, proven here and not through a process per case:
// boot.test.ts keeps two process cases for the exit code and the CONFIG_INVALID line. The variables
// the cases above already refuse when missing are not repeated.
const MISSING = [
  'CONEXUS_VERSION',
  'HUB_PORT',
  'LOG_LEVEL',
  'HUB_DATABASE_URL_FILE',
  'HUB_EDGE_PORT',
  'HUB_APPS_DOMAIN',
  'HUB_PUBLIC_ORIGIN',
  'HUB_SESSION_SECRET_FILE',
  'HUB_MAIL_API_URL',
  'HUB_MAIL_FROM',
  'HUB_MAIL_TOKEN_FILE',
  'HUB_APP_LOGIN_KEY_FILE',
  'HUB_CLOUDFLARE_API_URL',
  'HUB_CLOUDFLARE_ACCOUNT_ID',
  'HUB_APPS_NAMESPACE',
  'HUB_CLOUDFLARE_APPS_TOKEN_FILE',
  'HUB_TOOLS_ORIGIN',
  'HUB_TOOLS_ACCESS_CLIENT_ID_FILE',
  'HUB_TOOLS_ACCESS_CLIENT_SECRET_FILE',
  'HUB_INSTALLATION_ID',
] as const

const OUT_OF_FORMAT = [
  ['CONEXUS_VERSION', '0.1.0'],
  ['HUB_PORT', 'abc'],
  ['HUB_PORT', '70000'],
  ['LOG_LEVEL', 'loud'],
  ['HUB_EDGE_PORT', 'abc'],
  ['HUB_EDGE_PORT', '8080'],
  ['HUB_APPS_DOMAIN', 'Apps.Example.Test'],
  ['HUB_APPS_DOMAIN', 'localhost'],
  ['HUB_PUBLIC_ORIGIN', 'http://hub.example.test'],
  ['HUB_PUBLIC_ORIGIN', 'https://hub.example.test/'],
  ['HUB_MAIL_API_URL', 'ftp://mail.example.test/send'],
  ['HUB_MAIL_API_URL', 'http://mail.example.test/send'],
  ['HUB_MAIL_FROM', 'convites'],
  ['HUB_CLOUDFLARE_API_URL', 'http://cloudflare.example.test/client/v4'],
  ['HUB_CLOUDFLARE_ACCOUNT_ID', 'Conta'],
  ['HUB_APPS_NAMESPACE', 'conexus_apps'],
  ['HUB_TOOLS_ORIGIN', 'http://tools.example.test'],
  ['HUB_TOOLS_ORIGIN', 'https://tools.example.test/t'],
  ['HUB_INSTALLATION_ID', 'hub.example.test'],
  ['HUB_INSTALLATION_ID', 'ABCDEF0123456789ABCDEF'],
] as const

test('configuração: recusa ler sem uma variável, nomeando-a', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  for (const name of MISSING) {
    await t.test(`sem ${name}`, () => refusal({ ...env, [name]: undefined }, name))
  }
})

test('configuração: recusa ler um valor fora do formato, nomeando a variável', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  for (const [name, value] of OUT_OF_FORMAT) {
    await t.test(`${name}=${value}`, () => refusal({ ...env, [name]: value }, name))
  }
})

test('configuração: a chave da AWS só por arquivo, legível só pelo dono', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  assert.equal(readConfig('serve', env).aws.credentialsFile, env.AWS_SHARED_CREDENTIALS_FILE)
  for (const name of [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'AWS_PROFILE',
  ]) {
    refusal({ ...env, [name]: 'x' }, name)
  }
  refusal({ ...env, AWS_SHARED_CREDENTIALS_FILE: undefined }, 'AWS_SHARED_CREDENTIALS_FILE')
  chmodSync(env.AWS_SHARED_CREDENTIALS_FILE, 0o644)
  refusal(env, 'AWS_SHARED_CREDENTIALS_FILE')
})

test('configuração: sem receita o Hub não sobe; com ela, a versão é o sha-256 do arquivo', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const absent = new URL('file:///nonexistent/infra/aws/lake.template.json')
  assert.throws(
    () => readConfig('serve', env, absent),
    (error: unknown) => Reflect.get(Object(error), 'code') === 'CONFIG_INVALID',
  )
  const dir = mkdtempSync(join(tmpdir(), 'conexus-template-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const template = join(dir, 'lake.template.json')
  writeFileSync(template, '{}')
  assert.equal(
    readConfig('serve', env, new URL(`file://${template}`)).aws.templateVersion,
    '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
  )
})

test('configuração: o endereço da AWS de teste só no próprio computador', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  assert.equal(readConfig('serve', env).aws.endpoint, undefined)
  for (const endpoint of ['http://127.0.0.1:4566', 'http://localhost:4566']) {
    assert.equal(readConfig('serve', { ...env, HUB_AWS_ENDPOINT: endpoint }).aws.endpoint, endpoint)
  }
  for (const endpoint of [
    'https://cloudformation.us-east-2.amazonaws.com',
    'http://10.0.0.1:4566',
  ]) {
    refusal({ ...env, HUB_AWS_ENDPOINT: endpoint }, 'HUB_AWS_ENDPOINT')
  }
})
