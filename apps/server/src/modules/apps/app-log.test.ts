import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { get } from 'node:http'
import { test } from 'node:test'
import { APP_SESSION_HEADER } from '@conexus/contracts'
import { neonServer } from '../../infra/neon/test-neon.ts'
import { plantCompany } from '../../platform/identity/test-library.ts'
import { serveEnvironment, TEST_ORIGIN } from '../../testing/test-database.ts'
import { ANA_OWNER, hubWithMail, PASSWORD, personOn } from '../../testing/test-hub.ts'
import { spawnHub } from '../../testing/test-hub-process.ts'

const PEDIDOS = 'pedidos--empresa-a'

/** A navigation as the browser sends it, which Node's fetch cannot: it always says `cors`. */
function navigate(url: string, cookie = ''): Promise<{ status: number; location: string }> {
  const headers = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', cookie }
  return new Promise((resolve, reject) => {
    get(url, { headers }, (response) => {
      response.resume()
      resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? '' })
    }).on('error', reject)
  })
}

test('log: a passagem, a sessão e a recusa levam ids, nunca o código, o vínculo, a sessão ou o nome (S41)', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id, 'Empresa A', 'empresa-a')
  const neon = await neonServer(t)
  const environment = { ...serveEnvironment(t, hub.test.runtimeUrl), HUB_NEON_API_URL: neon.url }
  const spawned = await spawnHub(t, environment)
  const base = `http://127.0.0.1:${spawned.port}`
  const edge = `http://127.0.0.1:${spawned.edgePort}`
  const json = { origin: TEST_ORIGIN, 'content-type': 'application/json' }
  const secrets: string[] = []
  try {
    const signedIn = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { ...json, 'cf-connecting-ip': '203.0.113.9' },
      body: JSON.stringify({ email: ANA_OWNER.email, password: PASSWORD }),
    })
    const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    secrets.push(cookie.split('=')[1] ?? '')
    const created = await fetch(`${base}/api/companies/${companyId}/projects`, {
      method: 'POST',
      headers: { ...json, cookie, 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ name: 'Pedidos' }),
    })
    assert.equal(created.status, 201)
    const binding = randomBytes(32).toString('base64url')
    const hash = createHash('sha256').update(binding).digest('base64url')
    const open = `${base}/apps/open?${new URLSearchParams({ host: PEDIDOS, binding: hash })}`
    assert.equal((await navigate(open)).status, 303)
    const made = await navigate(open, cookie)
    assert.equal(made.status, 303)
    const code = String(new URL(made.location).searchParams.get('code'))
    const redeemed = await fetch(`${edge}/api/app-sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ host: PEDIDOS, code, binding }),
    })
    const session = String(Object(await redeemed.json()).session)
    secrets.push(binding, hash, code, session)
    await hub.test.asOwner(`delete from auth.member where company_id = $1`, [companyId])
    const refused = await fetch(`${edge}/api/app-sessions/current?host=${PEDIDOS}`, {
      headers: { [APP_SESSION_HEADER]: session },
    })
    assert.equal(refused.status, 403)
  } finally {
    await spawned.stop()
  }
  for (const message of ['APP_HANDOFF_CREATED', 'APP_SESSION_CREATED', 'APP_ACCESS_REFUSED']) {
    const line = spawned.lines.find((logged) => logged.msg === message)
    assert.equal(line?.companyId, companyId, message)
    assert.match(String(line?.projectId), /^[0-9a-f]{32}$/, message)
  }
  const printed = JSON.stringify(spawned.lines)
  for (const secret of secrets) assert.equal(printed.includes(secret), false)
  assert.doesNotMatch(printed, /Ana Lima|Pedidos/)
})
