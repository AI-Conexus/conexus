import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Email } from '@conexus/hub-api'
import { Failure } from '../../platform/failure.ts'
import { hubOn, SESSION_COOKIE } from './test-hub.ts'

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
