import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { appLogin, appLoginPassword, CompanyId, ProjectId, publishLogin } from '@conexus/contracts'
import { publishAddress, readAddress } from './app-read.ts'
import { testAppsConfig } from './test-cloudflare.ts'
import { pgTransport } from './test-company-postgres.ts'

const KEY = testAppsConfig().appLoginKey
const context = { transport: pgTransport, key: KEY.reveal() }

test('endereço de leitura: o login de leitura no host da empresa e no banco do app, com a senha derivada, sem chamar o Neon', async () => {
  const id = ProjectId.parse(randomBytes(16).toString('hex').replace(/^./, 'P'))
  const { readLogin } = appLogin(id)
  const url = new URL((await readAddress(context, 'ep-teste.neon.tech', id)).reveal())
  assert.deepEqual(
    [url.protocol, url.username, url.host, url.pathname, url.search],
    ['postgresql:', readLogin, 'ep-teste.neon.tech', '/neondb', '?sslmode=require'],
  )
  assert.equal(url.password, await appLoginPassword({ key: KEY.reveal(), login: readLogin }))
})

test('endereço do publicador: o publicador da empresa no host direto, com a senha derivada do seu nome', async () => {
  const [one, other] = ['a', 'b'].map((letter) => CompanyId.parse(letter.repeat(32)))
  if (one === undefined || other === undefined) throw new Error('two companies')
  const url = new URL((await publishAddress(context, 'ep-teste.neon.tech', one)).reveal())
  assert.deepEqual(
    [url.protocol, url.username, url.host, url.pathname, url.search],
    ['postgresql:', publishLogin(one), 'ep-teste.neon.tech', '/neondb', '?sslmode=require'],
  )
  assert.equal(
    url.password,
    await appLoginPassword({ key: KEY.reveal(), login: publishLogin(one) }),
  )
  const another = new URL((await publishAddress(context, 'ep-teste.neon.tech', other)).reveal())
  assert.notEqual(another.password, url.password, "one company's password opens no other")
})
