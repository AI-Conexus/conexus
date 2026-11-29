import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Email } from '@conexus/hub-api'
import {
  createTestDatabase,
  serveEnvironment,
  silent,
  testConfig,
  WRITE_HEADERS,
} from '../../platform/test-database.ts'
import { spawnHub } from '../../platform/test-hub-process.ts'
import { testMail } from '../../platform/test-mail.ts'
import { createIdentity } from './public.ts'

import { INVITEE, personOn, signIn, signOut, TEST_KIT } from './test-hub.ts'
import {
  codeOf,
  companyOn,
  INVITATION_PASSWORD,
  inviteMember,
  libraryCall,
  mailed,
  plantCompany,
} from './test-library.ts'

/** The invitation's password through the Hub's plugin, from a network address of its own. */
function writePassword(
  hub: Parameters<typeof libraryCall>[0],
  invitationId: string,
  body: { name?: string; password: string },
) {
  return libraryCall(hub, undefined, {
    method: 'POST',
    url: INVITATION_PASSWORD,
    body: { name: 'Davi Reis', ...body, invitationId },
  })
}

// The library's scrypt hash is a hex salt and a hex key joined by a colon.
const PASSWORD_HASH = /[0-9a-f]{16,}:[0-9a-f]{64,}/

test('invitation password creates a verified session but no membership or second mail', async (t) => {
  const { hub, invite } = await companyOn(t)
  const id = await invite()
  const before = (await mailed(hub)).length
  const response = await writePassword(hub, id, { password: '12345678' })
  assert.equal(response.statusCode, 200, response.body)
  assert.match(String(response.headers['set-cookie']), /__Host-conexus_session=/)
  assert.equal(hub.mail.sent.length, before)
  assert.deepEqual(
    await hub.test.asOwner(`select email_verified from auth.user where email = $1`, [INVITEE]),
    [{ email_verified: true }],
  )
  assert.deepEqual(
    await hub.test.asOwner(
      `select count(*)::int as members from auth.member m join auth.user u on u.id = m.user_id where u.email = $1`,
      [INVITEE],
    ),
    [{ members: 0 }],
  )
  const again = await writePassword(hub, id, { name: 'Other Name', password: 'different-password' })
  assert.deepEqual([again.statusCode, codeOf(again)], [409, 'INVITATION_PASSWORD_EXISTS'])
  assert.equal((await signIn(hub, { email: INVITEE, password: '12345678' })).statusCode, 200)
})

test('invitation password rejects lengths, serializes concurrent writers and rolls back failed session writes', async (t) => {
  const { hub, invite } = await companyOn(t)
  const id = await invite()
  function write(password: string) {
    return writePassword(hub, id, { password })
  }
  for (const size of [7, 129]) assert.equal((await write('a'.repeat(size))).statusCode, 400)
  const results = await Promise.all([write('a'.repeat(128)), write('other-password')])
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409])
  const winningPassword = results[0]?.statusCode === 200 ? 'a'.repeat(128) : 'other-password'
  assert.equal((await signIn(hub, { email: INVITEE, password: winningPassword })).statusCode, 200)
})

test('uma sessão que não grava: a pessoa e a senha ficam (o createUser da biblioteca já gravou), sem cookie, e o link passa a dizer HAS_PASSWORD', async (t) => {
  const { hub, invite } = await companyOn(t)
  const id = await invite()
  await hub.test.asOwner('revoke insert on auth.session from hub_runtime')
  const failed = await writePassword(hub, id, { password: 'a'.repeat(128) })
  assert.ok(failed.statusCode >= 500, String(failed.statusCode))
  assert.deepEqual([failed.headers['set-cookie']].flat().filter(Boolean), [])
  assert.deepEqual(
    await hub.test.asOwner(`select count(*)::int as users from auth.user where email = $1`, [
      INVITEE,
    ]),
    [{ users: 1 }],
  )
  await hub.test.asOwner('grant insert on auth.session to hub_runtime')
  const link = await hub.app.inject({ method: 'GET', url: `/api/invitations/${id}` })
  assert.equal(Object(Object(link.json()).invitation).kind, 'HAS_PASSWORD')
  assert.equal((await signIn(hub, { email: INVITEE, password: 'a'.repeat(128) })).statusCode, 200)
})

test('two companies inviting the same email cannot replace the winning password', async (t) => {
  const { hub, ana, invite } = await companyOn(t)
  const first = await invite()
  const secondCompany = await plantCompany(hub.test, ana.id, 'Outra Empresa')
  const second = await inviteMember(hub, ana, {
    email: INVITEE,
    role: 'member',
    organizationId: secondCompany,
  })
  const ids = [first, String(Object(second.json()).id)]
  const passwords = ['first-password', 'second-password']
  const replies = await Promise.all(
    ids.map((id, index) =>
      writePassword(hub, id, { name: 'Davi Costa', password: String(passwords[index]) }),
    ),
  )
  assert.deepEqual(replies.map((r) => r.statusCode).sort(), [200, 409])
  const winner = replies.findIndex((r) => r.statusCode === 200)
  assert.equal((await signIn(hub, { email: INVITEE, password: passwords[winner] })).statusCode, 200)
  assert.deepEqual(
    await hub.test.asOwner('select count(*)::int as users from auth.user where email = $1', [
      INVITEE,
    ]),
    [{ users: 1 }],
  )
})

test('as escritas do convite recusam origem ausente ou de outro site e corpo de formulário; a sessão revogada não aceita', async (t) => {
  const { hub, invite } = await companyOn(t)
  const davi = await personOn(hub, { name: 'Davi Costa', email: INVITEE })
  const id = await invite()
  const paths = [
    INVITATION_PASSWORD,
    '/api/auth/invitation/decline',
    '/api/auth/organization/accept-invitation',
  ]
  for (const url of paths) {
    for (const origin of [undefined, 'https://elsewhere.example.test']) {
      const reply = await hub.app.inject({
        method: 'POST',
        url,
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.7',
          ...(origin === undefined ? {} : { origin }),
          cookie: davi.cookie,
        },
        payload: JSON.stringify({ invitationId: id }),
      })
      assert.equal(reply.statusCode, 403, `${url} ${origin}`)
    }
    const media = await hub.app.inject({
      method: 'POST',
      url,
      headers: {
        ...WRITE_HEADERS,
        cookie: davi.cookie,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: `invitationId=${id}`,
    })
    assert.equal(media.statusCode, 415, url)
  }
  assert.equal((await signOut(hub, davi.cookie)).statusCode, 200)
  const revoked = await libraryCall(hub, davi, {
    method: 'POST',
    url: '/api/auth/organization/accept-invitation',
    body: { invitationId: id },
  })
  assert.equal(revoked.statusCode, 401)
  assert.deepEqual(
    await hub.test.asOwner('select status from auth.invitation where id = $1', [id]),
    [{ status: 'pending' }],
  )
})

test('senha que não grava: 503, nenhuma senha, o link continua valendo, e a saída não traz o erro do banco', async (t) => {
  const test = await createTestDatabase(t)
  const config = testConfig(test.runtimeUrl)
  const identity = createIdentity({
    kit: TEST_KIT,
    ...{ database: test.database, config, log: silent },
    sendMail: testMail(config),
  })
  const { link } = await identity.firstPerson({
    name: 'Ana Lima',
    email: Email.parse('ana@example.test'),
  })
  const token = link.split('#token=')[1]
  const { port, lines, stop } = await spawnHub(t, serveEnvironment(t, test.runtimeUrl))
  function setPassword() {
    return fetch(`http://127.0.0.1:${port}/api/auth/reset-password`, {
      method: 'POST',
      headers: WRITE_HEADERS,
      body: JSON.stringify({ token, newPassword: 'senha-nova-1' }),
    })
  }

  await test.asOwner('revoke insert on auth.account from hub_runtime')
  const failed = await setPassword()
  assert.equal(failed.status, 503)
  assert.equal(Object(await failed.json()).code, 'DATABASE_UNAVAILABLE')
  const left = await test.asOwner(`select
    (select count(*)::int from auth.account) as accounts,
    (select count(*)::int from auth.verification) as links`)
  assert.deepEqual(left, [{ accounts: 0, links: 1 }])

  await test.asOwner('grant insert on auth.account to hub_runtime')
  assert.equal((await setPassword()).status, 200)
  await stop()

  const [person] = await test.asOwner('select id from auth.user')
  const output = JSON.stringify(lines)
  assert.doesNotMatch(output, PASSWORD_HASH)
  assert.doesNotMatch(output, new RegExp(String(person?.id)))
  const messages = lines.map((line) => String(line.msg))
  assert.ok(messages.includes('DATABASE_UNAVAILABLE'), 'the failure was logged by its code')
})
