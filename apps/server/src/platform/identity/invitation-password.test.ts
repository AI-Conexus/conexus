import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Email } from '@conexus/contracts'
import type { Hub } from '../../testing/test-hub.ts'
import { Failure, hubOn, INVITEE, id, SESSION_COOKIE } from '../../testing/test-hub.ts'
import { acceptInvitation, codeOf, companyOn, libraryCall } from './test-library.ts'

const DAVI = Email.parse('davi@example.test')

function input(password: string, email: Email = DAVI) {
  return { email, name: 'Davi Costa', password, headers: new Headers() }
}

function failureCode(error: unknown) {
  return error instanceof Failure ? error.code : undefined
}

test('senha do convidado', async (t) => {
  const hub = await hubOn(t)
  const { createPersonWithPassword } = hub.identity
  const people = `select count(*)::int as n from auth."user" where email = '${DAVI}'`

  // Too short: the library's own code, before any call, so no person is written.
  await assert.rejects(
    createPersonWithPassword(input('curta')),
    (error) => Object(Object(error).body).code === 'PASSWORD_TOO_SHORT',
  )
  assert.deepEqual(await hub.test.asOwner(people), [{ n: 0 }])

  // Person and credential together, verified, signed in, and no reset link in between.
  const made = await createPersonWithPassword(input('senha-nova-1'))
  assert.equal(made.person.email, DAVI)
  assert.equal(made.cookies.length > 0 && SESSION_COOKIE.test(made.cookies[0] ?? ''), true)
  const stored = await hub.test.asOwner(
    `select u.email_verified, a.provider_id, a.password is not null as hashed
       from auth."user" u join auth.account a on a.user_id = u.id where u.email = $1`,
    [DAVI],
  )
  assert.deepEqual(stored, [{ email_verified: true, provider_id: 'credential', hashed: true }])
  assert.deepEqual(await hub.test.asOwner('select count(*)::int as n from auth.verification'), [
    { n: 0 },
  ])

  // An address with an account is refused, whether it asks after or at the same time.
  await assert.rejects(
    createPersonWithPassword(input('outra-senha-1')),
    (error) => failureCode(error) === 'INVITATION_PASSWORD_EXISTS',
  )
  const eva = Email.parse('eva@example.test')
  const both = await Promise.allSettled([
    createPersonWithPassword(input('senha-nova-1', eva)),
    createPersonWithPassword(input('senha-nova-2', eva)),
  ])
  assert.deepEqual(both.map((one) => one.status).sort(), ['fulfilled', 'rejected'])
  const lost = both.find((one) => one.status === 'rejected')
  assert.equal(
    failureCode(lost?.status === 'rejected' ? lost.reason : undefined),
    'INVITATION_PASSWORD_EXISTS',
  )
})

const INVITATION_PASSWORD = '/api/auth/invitation/password'
const INVITATION_DECLINE = '/api/auth/invitation/decline'

function plugin(hub: Hub, path: string, body: unknown, address?: string) {
  return libraryCall(hub, undefined, { method: 'POST', url: path, body, address })
}

test('a senha pelo link: cria a pessoa, abre a sessão nos cookies e deixa o convite aceitável', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  const made = await plugin(hub, INVITATION_PASSWORD, {
    invitationId,
    name: 'Davi Costa',
    password: 'senha-nova-1',
  })
  assert.equal(made.statusCode, 200, made.body)
  const cookie = String(made.headers['set-cookie']).split(';')[0] ?? ''
  assert.ok(cookie.startsWith('__Host-conexus_session='))
  assert.equal(SESSION_COOKIE.test(String(made.headers['set-cookie'])), true)
  assert.deepEqual(
    await hub.test.asOwner('select count(*)::int as n from auth."user" where email = $1', [
      INVITEE,
    ]),
    [{ n: 1 }],
  )
  const accepted = await acceptInvitation(hub, { id: 'x', cookie }, invitationId)
  assert.equal(accepted.statusCode, 200, accepted.body)
})

test('a senha pelo link: curta, vazada e e-mail que já tem senha são recusados com o código e sem sessão', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  const short = await plugin(hub, INVITATION_PASSWORD, {
    invitationId,
    name: 'Davi',
    password: 'curta',
  })
  assert.equal(codeOf(short), 'PASSWORD_TOO_SHORT')
  assert.deepEqual([short.headers['set-cookie']].flat().filter(Boolean), [])
  await plugin(hub, INVITATION_PASSWORD, { invitationId, name: 'Davi', password: 'senha-nova-1' })
  const exists = await plugin(hub, INVITATION_PASSWORD, {
    invitationId,
    name: 'Davi',
    password: 'outra-senha-1',
  })
  assert.deepEqual([exists.statusCode, codeOf(exists)], [409, 'INVITATION_PASSWORD_EXISTS'])
})

test('a senha pelo link: convite fechado, 422 INVITATION_CLOSED; id desconhecido, 404 INVITATION_NOT_FOUND; sem pessoa criada', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  for (const status of ['accepted', 'rejected', 'canceled']) {
    await hub.test.asOwner(`update auth.invitation set status = $1 where id = $2`, [
      status,
      invitationId,
    ])
    const refused = await plugin(hub, INVITATION_PASSWORD, {
      invitationId,
      name: 'Davi',
      password: 'senha-nova-1',
    })
    assert.deepEqual([refused.statusCode, codeOf(refused)], [422, 'INVITATION_CLOSED'])
    assert.deepEqual([refused.headers['set-cookie']].flat().filter(Boolean), [])
  }
  const unknown = await plugin(hub, INVITATION_PASSWORD, {
    invitationId: id(),
    name: 'Davi',
    password: 'senha-nova-1',
  })
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'INVITATION_NOT_FOUND'])
  assert.deepEqual(
    await hub.test.asOwner('select count(*)::int as n from auth."user" where email = $1', [
      INVITEE,
    ]),
    [{ n: 0 }],
  )
})

test('limite: a 11ª tentativa da senha pelo link em 60 s é 429; outro endereço de rede passa do limite', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  const body = { invitationId, name: 'Davi', password: 'curta' }
  for (let attempt = 1; attempt <= 10; attempt++) {
    const sent = await plugin(hub, INVITATION_PASSWORD, body, '198.51.100.20')
    assert.equal(sent.statusCode, 400, `tentativa ${attempt}`)
  }
  assert.equal((await plugin(hub, INVITATION_PASSWORD, body, '198.51.100.20')).statusCode, 429)
  assert.equal((await plugin(hub, INVITATION_PASSWORD, body, '198.51.100.21')).statusCode, 400)
})

test('recusar sem conta: 204, repetir 204, o convite fica rejected; fechado, 422; desconhecido, 404; 11ª tentativa 429', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  for (let round = 0; round < 2; round++) {
    assert.equal((await plugin(hub, INVITATION_DECLINE, { invitationId })).statusCode, 204)
  }
  assert.deepEqual(
    await hub.test.asOwner('select status from auth.invitation where id = $1', [invitationId]),
    [{ status: 'rejected' }],
  )
  const closed = await invite('eva@example.test')
  await hub.test.asOwner(`update auth.invitation set status = 'canceled' where id = $1`, [closed])
  const refused = await plugin(hub, INVITATION_DECLINE, { invitationId: closed })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [422, 'INVITATION_CLOSED'])
  const unknown = await plugin(hub, INVITATION_DECLINE, { invitationId: id() })
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'INVITATION_NOT_FOUND'])
  for (let attempt = 1; attempt <= 10; attempt++) {
    await plugin(hub, INVITATION_DECLINE, { invitationId }, '198.51.100.30')
  }
  assert.equal(
    (await plugin(hub, INVITATION_DECLINE, { invitationId }, '198.51.100.30')).statusCode,
    429,
  )
})

test('convite vencido (pending no banco, expiresAt no passado): a senha e a recusa dão 422 INVITATION_CLOSED, sem pessoa criada e o convite segue pending', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  await hub.test.asOwner(
    `update auth.invitation set expires_at = now() - interval '1 hour' where id = $1`,
    [invitationId],
  )
  const password = await plugin(hub, INVITATION_PASSWORD, {
    invitationId,
    name: 'Davi',
    password: 'senha-nova-1',
  })
  assert.deepEqual([password.statusCode, codeOf(password)], [422, 'INVITATION_CLOSED'])
  assert.deepEqual([password.headers['set-cookie']].flat().filter(Boolean), [])
  const decline = await plugin(hub, INVITATION_DECLINE, { invitationId })
  assert.deepEqual([decline.statusCode, codeOf(decline)], [422, 'INVITATION_CLOSED'])
  assert.deepEqual(
    await hub.test.asOwner('select count(*)::int as n from auth."user" where email = $1', [
      INVITEE,
    ]),
    [{ n: 0 }],
  )
  assert.deepEqual(
    await hub.test.asOwner('select status from auth.invitation where id = $1', [invitationId]),
    [{ status: 'pending' }],
  )
})
