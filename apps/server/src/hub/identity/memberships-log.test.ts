import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { serveEnvironment, TEST_ORIGIN } from '../../platform/test-database.ts'
import { spawnHub } from '../../platform/test-hub-process.ts'
import { ANA_OWNER, BRUNO, CARLA, hubWithMail, id, PASSWORD, personOn } from './test-hub.ts'
import { memberIdOf, plantCompany } from './test-library.ts'

const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }

/** Ana owns the company; Bruno and Carla are its administrators and Davi a member. */
async function company(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const bruno = await personOn(hub, BRUNO)
  const carla = await personOn(hub, CARLA)
  const davi = await personOn(hub, DAVI)
  const companyId = await plantCompany(hub.test, ana.id)
  for (const [person, role] of [
    [bruno, 'admin'],
    [carla, 'admin'],
    [davi, 'member'],
  ] as const) {
    await hub.test.asOwner(
      `insert into auth.member (id, company_id, user_id, role, created_at)
        values ($1, $2, $3, $4, now())`,
      [id(), companyId, person.id, role],
    )
  }
  return { hub, ana, bruno, carla, davi, companyId }
}

test('log: tirar e mudar papel deixam MEMBER_REMOVED e MEMBER_ROLE_CHANGED com ids e papel, nunca nome ou e-mail', async (t) => {
  const c = await company(t)
  const environment = { ...serveEnvironment(t, c.hub.test.runtimeUrl) }
  const { port, lines, stop } = await spawnHub(t, environment)
  async function send(method: string, path: string, cookie: string | undefined, body?: unknown) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        origin: TEST_ORIGIN,
        'cf-connecting-ip': '198.51.100.20',
        ...(cookie === undefined ? {} : { cookie }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    })
    const entered = String(response.headers.get('set-cookie')).split(';')[0] ?? ''
    return { status: response.status, cookie: entered }
  }
  // The spawned Hub signs its own cookies, so Ana enters through it.
  const ana = await send('POST', '/api/auth/sign-in/email', undefined, {
    email: ANA_OWNER.email,
    password: PASSWORD,
  })
  const organizationId = c.companyId
  const memberId = await memberIdOf(c.hub, organizationId, c.davi.id)
  const changed = await send('POST', '/api/auth/organization/update-member-role', ana.cookie, {
    memberId,
    role: 'admin',
    organizationId,
  })
  const memberIdOrEmail = await memberIdOf(c.hub, organizationId, c.bruno.id)
  const removed = await send('POST', '/api/auth/organization/remove-member', ana.cookie, {
    memberIdOrEmail,
    organizationId,
  })
  const carla = await send('POST', '/api/auth/sign-in/email', undefined, {
    email: CARLA.email,
    password: PASSWORD,
  })
  const leaving = await send('POST', '/api/auth/organization/leave', carla.cookie, {
    organizationId,
  })
  await stop()
  assert.deepEqual([changed.status, removed.status, leaving.status], [200, 200, 200])
  const events = lines.filter((line) => /^(MEMBER_|CONVERSATIONS_)/.test(String(line.msg)))
  assert.deepEqual(
    events.map((line) => [line.msg, line.companyId, line.personId, line.by, line.role]),
    [
      ['MEMBER_ROLE_CHANGED', c.companyId, c.davi.id, c.ana.id, 'admin'],
      ['CONVERSATIONS_RELEASED', c.companyId, c.bruno.id, undefined, undefined],
      ['MEMBER_REMOVED', c.companyId, c.bruno.id, c.ana.id, 'admin'],
      ['CONVERSATIONS_RELEASED', c.companyId, c.carla.id, undefined, undefined],
      ['MEMBER_LEFT', c.companyId, c.carla.id, c.carla.id, 'admin'],
    ],
  )
  const output = JSON.stringify(lines)
  for (const kept of [BRUNO.email, DAVI.email, DAVI.name, BRUNO.name]) {
    assert.doesNotMatch(output, new RegExp(kept))
  }
})
