import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import {
  ATTEMPT_KEY_HEADER,
  Email,
  listCompanies,
  listProjectPeople,
  listProjects,
  listTeams,
} from '@conexus/hub-api'
import type { APIRequestContext } from 'playwright-core'
import { request } from 'playwright-core'
import { z } from 'zod'
import { TEST_ORIGIN } from '../../apps/server/src/platform/test-database.ts'
import type { Logins } from '../../scripts/test-company.ts'
import { resetTestCompany } from '../../scripts/test-company.ts'
import { liveHub, mailProvider, PASSWORD, personWithPassword, plantCompany } from './live-hub.ts'

// The command that makes the founder's test company and puts it back, run against a real Hub on a
// real database (step 1819, U1). The state is read and spoiled through the Hub's public routes with
// the owner's session; SQL only plants the other company and holds or frees a nickname.
const LOGINS: Logins = {
  operator: { email: Email.parse('ana@example.test'), password: PASSWORD },
  mailbox: Email.parse('voce@example.test'),
  password: 'senha-de-teste-1',
}
const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts', 'test-company.ts')
const ROLES = {
  dono: 'owner',
  alice: 'admin',
  dora: 'developer',
  bia: 'developer',
  caio: 'member',
  edu: 'member',
}
const LIBRARY = '/api/auth/organization'
const Members = z.object({
  members: z.array(
    z.object({
      id: z.string(),
      userId: z.string(),
      role: z.string(),
      user: z.object({ email: z.string() }),
    }),
  ),
})
const Pending = z.array(z.object({ status: z.string() }))
const Created = z.object({ id: z.string() })

function emailOf(nick: string) {
  return `voce+${nick}@example.test`
}

let rounds = 0
function address() {
  return `198.51.100.${200 + rounds++}`
}

async function start(t: TestContext) {
  const hub = await liveHub(t, (await mailProvider(t)).url)
  await personWithPassword(hub.database, {
    name: 'Ana Lima',
    email: 'ana@example.test',
    role: 'admin',
  })
  const url = `http://localhost:${hub.port}`
  const clients: APIRequestContext[] = []
  t.after(() => Promise.all(clients.map((client) => client.dispose())))
  /** A person's own cookies, to the Hub's public name; `null` when the login is refused. */
  async function enter(email: string, password: string) {
    const client = await request.newContext({
      baseURL: url,
      extraHTTPHeaders: { origin: TEST_ORIGIN, 'cf-connecting-ip': address() },
    })
    clients.push(client)
    const entered = await client.post('/api/auth/sign-in/email', { data: { email, password } })
    return entered.status() === 200 ? client : null
  }
  async function as(nick: string) {
    const client = await enter(emailOf(nick), LOGINS.password)
    assert.ok(client, `${nick} did not enter`)
    return client
  }
  /** The command, as the firstmate runs it, from a new address each time (10 a minute per route). */
  function run() {
    const headers = { origin: TEST_ORIGIN, 'cf-connecting-ip': address() }
    return resetTestCompany({ url, headers }, LOGINS)
  }
  return { hub, run, as, enter }
}
type Started = Awaited<ReturnType<typeof start>>

async function hit(client: APIRequestContext, method: string, path: string, data?: unknown) {
  const answer = await client.fetch(path, {
    method,
    data,
    headers: { [ATTEMPT_KEY_HEADER]: randomUUID() },
  })
  assert.ok(answer.ok(), `${method} ${path} answered ${answer.status()}`)
  return answer.status() === 204 ? undefined : await answer.json()
}

/** What the founder sees in the company, read as its owner. */
async function stand(s: Started) {
  const owner = await s.as('dono')
  const { companies } = listCompanies.success.body.parse(await hit(owner, 'GET', '/api/companies'))
  const ours = companies.filter(
    ({ company, role }) => company.name === 'Empresa de teste' && role === 'owner',
  )
  assert.equal(ours.length, 1)
  const companyId = String(ours[0]?.company.id)
  const org = `organizationId=${companyId}`
  const { members } = Members.parse(await hit(owner, 'GET', `${LIBRARY}/list-members?${org}`))
  const pending = Pending.parse(await hit(owner, 'GET', `${LIBRARY}/list-invitations?${org}`))
  const home = `/api/companies/${companyId}`
  const { teams } = listTeams.success.body.parse(await hit(owner, 'GET', `${home}/teams`))
  const listed = listProjects.success.body.parse(await hit(owner, 'GET', `${home}/projects`))
  const projects = []
  for (const { id, name } of listed.projects) {
    const read = await hit(owner, 'GET', `${home}/projects/${id}/people`)
    const creator = listProjectPeople.success.body
      .parse(read)
      .people.find((person) => person.creator)
    projects.push({ name, creator: creator?.email })
  }
  return {
    companyId,
    roles: Object.fromEntries(members.map(({ user, role }) => [user.email, role])),
    userIds: Object.fromEntries(members.map(({ user, userId }) => [user.email, userId])),
    pending: pending.filter(({ status }) => status === 'pending').length,
    teams: teams.map(({ name, members: inside }) => ({
      name,
      members: inside.map((one) => one.personId),
    })),
    projects,
  }
}

async function agreed(s: Started) {
  const seen = await stand(s)
  const expected = Object.fromEntries(
    Object.entries(ROLES).map(([nick, role]) => [emailOf(nick), role]),
  )
  assert.deepEqual(seen.roles, expected)
  assert.equal(seen.pending, 0)
  assert.deepEqual(seen.teams, [{ name: 'Vendedores', members: [seen.userIds[emailOf('caio')]] }])
  assert.deepEqual(seen.projects, [{ name: 'Pedidos', creator: emailOf('dora') }])
  return seen
}

test('empresa nova: seis pessoas, Vendedores só com Caio, Pedidos de Dora, e todas entram', async (t) => {
  const s = await start(t)
  await s.run()
  await agreed(s)
  for (const nick of Object.keys(ROLES)) {
    const person = await s.as(nick)
    const { companies } = listCompanies.success.body.parse(
      await hit(person, 'GET', '/api/companies'),
    )
    assert.deepEqual(
      companies.map(({ company }) => company.name),
      ['Empresa de teste'],
    )
  }
})

/** A person the owner invites through the library, who makes a password from the link and accepts. */
async function addPerson(s: Started, owner: APIRequestContext, companyId: string, email: string) {
  const data = { email, role: 'member', organizationId: companyId }
  const { id } = Created.parse(await hit(owner, 'POST', `${LIBRARY}/invite-member`, data))
  const fresh = await request.newContext({
    baseURL: `http://localhost:${s.hub.port}`,
    extraHTTPHeaders: { origin: TEST_ORIGIN, 'cf-connecting-ip': address() },
  })
  const body = { invitationId: id, name: 'Extra', password: LOGINS.password }
  await hit(fresh, 'POST', '/api/auth/invitation/password', body)
  await hit(fresh, 'POST', `${LIBRARY}/accept-invitation`, { invitationId: id })
  await fresh.dispose()
}

test('reposição: o que se estraga volta, com o mesmo id de empresa', async (t) => {
  const s = await start(t)
  await s.run()
  const before = await stand(s)
  const owner = await s.as('dono')
  const org = before.companyId
  const { members } = Members.parse(
    await hit(owner, 'GET', `${LIBRARY}/list-members?organizationId=${org}`),
  )
  function memberOf(nick: string) {
    return members.find(({ user }) => user.email === emailOf(nick))?.id
  }
  await hit(owner, 'POST', `${LIBRARY}/remove-member`, {
    memberIdOrEmail: memberOf('edu'),
    organizationId: org,
  })
  await hit(owner, 'POST', `${LIBRARY}/update-member-role`, {
    memberId: memberOf('bia'),
    role: 'member',
    organizationId: org,
  })
  const home = `/api/companies/${org}`
  const { projects } = listProjects.success.body.parse(await hit(owner, 'GET', `${home}/projects`))
  for (const { id, name } of projects)
    await hit(owner, 'DELETE', `${home}/projects/${id}`, { name })
  await addPerson(s, owner, org, 'extra@example.test')
  await hit(owner, 'POST', `${LIBRARY}/invite-member`, {
    email: 'pendente@example.test',
    role: 'member',
    organizationId: org,
  })
  await hit(owner, 'POST', `${LIBRARY}/create-team`, { name: 'Sobra', organizationId: org })
  await hit(owner, 'POST', `${home}/projects`, { name: 'Sobra' })
  await s.run()
  const after = await agreed(s)
  assert.equal(after.companyId, org)
})

test('outra empresa do mesmo dono, no mesmo Hub, fica igual com o seu Projeto', async (t) => {
  const s = await start(t)
  await s.run()
  const owner = await s.as('dono')
  const ownerId = String((await stand(s)).userIds[emailOf('dono')])
  const guest = await personWithPassword(s.hub.database, { name: 'Gil', email: 'gil@example.test' })
  const other = await plantCompany(s.hub.database, ownerId, guest)
  await hit(owner, 'PUT', `/api/companies/${other}/nickname`, { nickname: 'empresa-a' })
  await hit(owner, 'POST', `/api/companies/${other}/projects`, { name: 'Do Gil' })
  async function read() {
    return {
      members: await hit(owner, 'GET', `${LIBRARY}/list-members?organizationId=${other}`),
      projects: await hit(owner, 'GET', `/api/companies/${other}/projects`),
    }
  }
  const before = await read()
  await s.run()
  assert.deepEqual(await read(), before)
  await agreed(s)
})

test('o apelido já é outro: o comando para com COMPANY_NICKNAME_SET e o Projeto fica', async (t) => {
  const s = await start(t)
  await s.run()
  const before = await stand(s)
  await s.hub.database.asOwner('update auth.company set nickname = $2 where id = $1', [
    before.companyId,
    'outro-apelido',
  ])
  await assert.rejects(
    s.run(),
    /PUT \/api\/companies\/\{companyId\}\/nickname: 409 COMPANY_NICKNAME_SET/,
  )
  assert.deepEqual((await stand(s)).projects, [{ name: 'Pedidos', creator: emailOf('dora') }])
})

test('outra empresa de mesmo nome, antes na lista, onde o dono de teste é só membro, não é a dele', async (t) => {
  const s = await start(t)
  await s.run()
  const before = await stand(s)
  const host = await personWithPassword(s.hub.database, { name: 'Gil', email: 'gil@example.test' })
  const earlier = '0'.repeat(32)
  await s.hub.database.asOwner(
    `insert into auth.company (id, name, slug, created_at, attempt_key, nickname)
      values ($1, 'Empresa de teste', $1, now(), $1, 'empresa-do-gil')`,
    [earlier],
  )
  for (const [user, role] of [
    [host, 'owner'],
    [before.userIds[emailOf('dono')], 'member'],
  ]) {
    await s.hub.database.asOwner(
      `insert into auth.member (id, company_id, user_id, role, created_at)
        values ($1, $2, $3, $4, now())`,
      [randomUUID().replaceAll('-', ''), earlier, user, role],
    )
  }
  await s.run()
  const after = await agreed(s)
  assert.equal(after.companyId, before.companyId)
})

/** What the command prints on a refusal keeps to the route, the status and the code. */
function assertKept(message: string, ...secrets: string[]) {
  for (const secret of secrets) assert.ok(!message.includes(secret), 'the message carries a secret')
}

test('interrompido: senha vazada depois do cadastro, e apelido preso antes dele; rodar de novo termina', async (t) => {
  const s = await start(t)
  s.hub.database.passwords.leaked.add(LOGINS.password)
  await assert.rejects(s.run(), (error: Error) => {
    assert.match(error.message, /POST \/api\/auth\/invitation\/password: 400 PASSWORD_COMPROMISED/)
    assertKept(error.message, LOGINS.password, 'example.test')
    return true
  })
  s.hub.database.passwords.leaked.delete(LOGINS.password)
  await s.run()
  const first = await agreed(s)

  const holder = await personWithPassword(s.hub.database, {
    name: 'Gil',
    email: 'gil@example.test',
  })
  const second = await personWithPassword(s.hub.database, {
    name: 'Hana',
    email: 'hana@example.test',
  })
  const other = await plantCompany(s.hub.database, holder, second)
  const nickname = 'update auth.company set nickname = $2 where id = $1'
  await s.hub.database.asOwner(nickname, [first.companyId, null])
  await s.hub.database.asOwner(nickname, [other, 'empresa-de-teste'])
  await assert.rejects(s.run(), (error: Error) => {
    assert.match(
      error.message,
      /PUT \/api\/companies\/\{companyId\}\/nickname: 409 COMPANY_NICKNAME_TAKEN/,
    )
    assertKept(error.message, first.companyId, other, 'example.test')
    return true
  })
  await s.hub.database.asOwner(nickname, [other, null])
  await s.run()
  assert.equal((await agreed(s)).companyId, first.companyId)
})

test('arquivo de logins inválido: sai com 1 antes de chamar o Hub e mostra o que foi recusado, sem valores', () => {
  const folder = mkdtempSync(join(tmpdir(), 'test-company-'))
  const secret = 'segredo-x'
  const short = join(folder, 'short.json')
  const login = {
    operator: { email: 'ana@example.test', password: 'curta' },
    mailbox: 'voce@example.test',
  }
  writeFileSync(short, JSON.stringify({ ...login, password: 'senha-de-teste-1' }))
  const broken = join(folder, 'broken.json')
  writeFileSync(broken, `password = ${secret}`)
  const refused = spawnSync(process.execPath, [SCRIPT, short], { encoding: 'utf8' })
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /operator\.password/)
  assertKept(refused.stderr, 'curta', 'ana@example.test', 'senha-de-teste-1')
  const notJson = spawnSync(process.execPath, [SCRIPT, broken], { encoding: 'utf8' })
  assert.equal(notJson.status, 1)
  assert.ok(notJson.stderr.length > 0)
  assertKept(notJson.stderr, secret)
  const missing = spawnSync(process.execPath, [SCRIPT, join(folder, 'nao-existe.json')], {
    encoding: 'utf8',
  })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /ENOENT/)
  assert.doesNotMatch(missing.stderr, /not JSON/)
  assertKept(missing.stderr, folder)
})
