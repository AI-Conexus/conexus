import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WRITE_HEADERS } from '../../testing/test-database.ts'
import { ANA_ACCOUNT, hubWithAna, PASSWORD, signedIn } from '../../testing/test-hub.ts'

const SESSION_TOKEN = /"token"/

test('o token da sessão não sai em corpo HTTP, e o servidor o mantém', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  const [row] = await hub.test.asOwner('select token from auth.session')
  const token = String(row?.token)

  const read = await hub.app.inject({
    method: 'GET',
    url: '/api/auth/get-session',
    headers: { cookie },
  })
  assert.equal(read.statusCode, 200)
  assert.equal(read.json().user.id, ANA_ACCOUNT.id)
  assert.equal(read.body.includes(token), false)
  assert.doesNotMatch(read.body, SESSION_TOKEN)

  const entered = await hub.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: WRITE_HEADERS,
    payload: JSON.stringify({ email: ANA_ACCOUNT.email, password: PASSWORD }),
  })
  assert.equal(entered.statusCode, 200)
  assert.equal(entered.json().user.id, ANA_ACCOUNT.id)
  assert.doesNotMatch(entered.body, SESSION_TOKEN)
  assert.match(String(entered.headers['set-cookie']), /^__Host-conexus_session=/)

  const headers = new Headers({ cookie })
  assert.equal((await hub.auth.api.getSession({ headers }))?.session.token, token)
  const signed = await hub.auth.api.signInEmail({
    body: { email: ANA_ACCOUNT.email, password: PASSWORD },
  })
  assert.equal(typeof signed.token, 'string')
})
