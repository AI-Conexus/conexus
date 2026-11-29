import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { Email } from '@conexus/hub-api'
import { createHub, subjectsOf } from '../../main.ts'
import { testAppPorts } from '../../platform/test-app-ports.ts'
import {
  createTestDatabase,
  silent,
  testConfig,
  WRITE_HEADERS,
} from '../../platform/test-database.ts'
import { testMail } from '../../platform/test-mail.ts'
import { createStatus } from '../status/public.ts'
import { createIdentity } from './public.ts'
import { INVITEE, TEST_KIT } from './test-hub.ts'
import { codeOf, companyOn, INVITATION_PASSWORD, libraryCall } from './test-library.ts'

const LEAKED = '123456789'
const CLEAN = 'uma-senha-que-ninguem-vazou-7'
const TOKEN = /token=([A-Za-z0-9]+)/

/** A Hub whose first person has a link to create the password, and the fake of the leak service. */
async function linked(t: TestContext) {
  const test = await createTestDatabase(t)
  const config = testConfig(test.runtimeUrl)
  const status = createStatus({ version: config.version, database: test.database })
  const sendMail = testMail(config)
  const identity = createIdentity({
    kit: TEST_KIT,
    database: test.database,
    config,
    log: silent,
    sendMail,
  })
  const subjects = subjectsOf({
    mastraPool: test.mastraPool,
    database: test.database,
    config,
    identity,
    sendMail,
    ...testAppPorts(config),
    log: silent,
  })
  const app = await createHub(config, { status, identity, ...subjects })
  t.after(() => app.close())
  const { link } = await identity.firstPerson({
    name: 'Ana Lima',
    email: Email.parse('ana@example.test'),
  })
  const token = String(link.match(TOKEN)?.[1])
  test.passwords.leaked.add(LEAKED)
  function reset(token: string, newPassword: string) {
    return app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      headers: WRITE_HEADERS,
      payload: JSON.stringify({ token, newPassword }),
    })
  }
  return {
    test,
    set: (password: string) => reset(token, password),
    tokenWith: (other: string) => reset(other, CLEAN),
  }
}

test('vazada ao redefinir: 400 PASSWORD_COMPROMISED, o link continua e a senha limpa passa', async (t) => {
  const { test: db, set } = await linked(t)
  const refused = await set(LEAKED)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [400, 'PASSWORD_COMPROMISED'])
  assert.deepEqual(
    await db.asOwner(
      `select count(*)::int as accounts from auth.account where provider_id = 'credential'`,
    ),
    [{ accounts: 0 }],
  )
  assert.equal((await set(CLEAN)).statusCode, 200)
  // Only the first five characters of the hash leave the server.
  assert.deepEqual(
    db.passwords.asked.map((prefix) => /^[0-9A-F]{5}$/.test(prefix)),
    [true, true],
  )
})

test('vazada no convite: 400 PASSWORD_COMPROMISED, o convite fica pending e sem senha, e a limpa passa', async (t) => {
  const { hub, invite } = await companyOn(t)
  hub.test.passwords.leaked.add(LEAKED)
  const id = await invite()
  async function create(password: string) {
    return await libraryCall(hub, undefined, {
      method: 'POST',
      url: INVITATION_PASSWORD,
      body: { invitationId: id, name: 'Davi Reis', password },
    })
  }
  const refused = await create(LEAKED)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [400, 'PASSWORD_COMPROMISED'])
  assert.deepEqual(
    await hub.test.asOwner(`select status, revision from auth.invitation where id = $1`, [id]),
    [{ status: 'pending', revision: 0 }],
  )
  assert.deepEqual(
    await hub.test.asOwner(`select 1 from auth.user where email = $1`, [INVITEE]),
    [],
  )
  assert.equal((await create(CLEAN)).statusCode, 200)
})

test('fora: com o serviço fora do ar a senha não é aceita, o link continua e, de volta, a senha limpa passa', async (t) => {
  const { test: db, set } = await linked(t)
  db.passwords.mode = 'DOWN'
  const refused = await set(CLEAN)
  // The library's check answers its own 500, with no code: the screen reads it as the generic failure.
  assert.deepEqual([refused.statusCode, codeOf(refused)], [500, undefined])
  assert.deepEqual(
    await db.asOwner(
      `select count(*)::int as accounts from auth.account where provider_id = 'credential'`,
    ),
    [{ accounts: 0 }],
  )
  db.passwords.mode = 'CLEAN'
  assert.equal((await set(CLEAN)).statusCode, 200)
})

test('link primeiro: um token inventado ou vencido dá INVALID_TOKEN sem perguntar ao serviço de senhas vazadas', async (t) => {
  const { test: db, set, tokenWith } = await linked(t)
  const made = await tokenWith('inventado')
  assert.deepEqual([made.statusCode, codeOf(made)], [400, 'INVALID_TOKEN'])
  await db.asOwner(`update auth.verification set expires_at = now() - interval '1 minute'`)
  const expired = await set(CLEAN)
  assert.deepEqual([expired.statusCode, codeOf(expired)], [400, 'INVALID_TOKEN'])
  assert.deepEqual(db.passwords.asked, [])
})
