import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { serveEnvironment, TEST_ORIGIN } from '../../testing/test-database.ts'
import {
  ANA_OWNER,
  BRUNO,
  CARLA,
  hubWithMail,
  id,
  PASSWORD,
  personOn,
} from '../../testing/test-hub.ts'
import { spawnHub } from '../../testing/test-hub-process.ts'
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

/** The Hub as its own process, whose log is read from its output, and a way to send to it. */
async function served(t: TestContext, runtimeUrl: Parameters<typeof serveEnvironment>[1]) {
  const environment = { ...serveEnvironment(t, runtimeUrl) }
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
  return { send, lines, stop }
}

test('o Hub servido: tirar, mudar papel e sair deixam a linha no registro e nenhum nome ou e-mail no log', async (t) => {
  const c = await company(t)
  const { send, lines, stop } = await served(t, c.hub.test.runtimeUrl)
  // The spawned Hub signs its own cookies, so Ana enters through it.
  const ana = await send('POST', '/api/auth/sign-in/email', undefined, {
    email: ANA_OWNER.email,
    password: PASSWORD,
  })
  const organizationId = c.companyId
  const davi = `/api/companies/${organizationId}/members/${c.davi.id}`
  const changed = await send('PUT', davi, ana.cookie, {
    from: { role: 'member' },
    set: { role: 'admin' },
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
  // The acts themselves are lines of the company's administration record, not of the log.
  const events = lines.filter((line) => /^(MEMBER_|CONVERSATIONS_)/.test(String(line.msg)))
  assert.deepEqual(
    events.map((line) => [line.msg, line.companyId, line.personId]),
    [
      ['MEMBER_ROLE_CHANGED', c.companyId, c.davi.id],
      ['CONVERSATIONS_RELEASED', c.companyId, c.bruno.id],
      ['CONVERSATIONS_RELEASED', c.companyId, c.carla.id],
    ],
  )
  const kept = await c.hub.test.asOwner(
    `select kind, actor_id, actor_kind, subject_person_id, detail from audit.admin_entry
      order by at`,
  )
  assert.deepEqual(
    kept.map((row) => Object.values(Object(row))),
    [
      ['MEMBER_ROLE_CHANGED', c.ana.id, 'MEMBER', c.davi.id, { role: 'admin' }],
      ['MEMBER_REMOVED', c.ana.id, 'MEMBER', c.bruno.id, {}],
      ['MEMBER_LEFT', c.carla.id, 'SELF', c.carla.id, {}],
    ],
  )
  const output = JSON.stringify(lines)
  for (const kept of [BRUNO.email, DAVI.email, DAVI.name, BRUNO.name]) {
    assert.doesNotMatch(output, new RegExp(kept))
  }
})

test('banco recusa a linha: o log diz o tipo e os ids, e o ato fica', async (t) => {
  const c = await company(t)
  await c.hub.test.asOwner('revoke insert on audit.admin_entry from hub_company')
  const { send, lines, stop } = await served(t, c.hub.test.runtimeUrl)
  const ana = await send('POST', '/api/auth/sign-in/email', undefined, {
    email: ANA_OWNER.email,
    password: PASSWORD,
  })
  const organizationId = c.companyId
  const memberIdOrEmail = await memberIdOf(c.hub, organizationId, c.davi.id)
  const removed = await send('POST', '/api/auth/organization/remove-member', ana.cookie, {
    memberIdOrEmail,
    organizationId,
  })
  await stop()
  assert.equal(removed.status, 200)
  assert.deepEqual(
    await c.hub.test.asOwner('select role from auth.member where user_id = $1', [c.davi.id]),
    [],
  )
  const [line, ...others] = lines.filter((one) => one.msg === 'ADMIN_ENTRY_NOT_RECORDED')
  assert.deepEqual(
    [others, line?.companyId, line?.by, line?.kind, line?.subjectPersonId],
    [[], c.companyId, c.ana.id, 'MEMBER_REMOVED', c.davi.id],
  )
  assert.doesNotMatch(JSON.stringify(lines), new RegExp(DAVI.email))
})
