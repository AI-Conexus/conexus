import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { queued, TEST_ORIGIN } from '../../testing/test-database.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { ANA, BRUNO, CARLA, hubWithMail, id, personOn, post } from '../../testing/test-hub.ts'
import { until } from '../../testing/test-until.ts'
import { acceptInvitation, codeOf } from '../identity/test-library.ts'

const OWNER = { name: 'Davi Costa', email: 'davi@example.test' }
const BODY = {
  cnpj: '12.ABC.345/01DE-35',
  legalName: 'Empresa Teste Ltda',
  name: 'Empresa Teste',
  ownerEmail: OWNER.email,
}

function call(hub: Hub, person: Person, method: 'GET' | 'PUT', url: string, body?: object) {
  return hub.app.inject({
    method,
    url,
    headers: {
      origin: TEST_ORIGIN,
      cookie: person.cookie,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { payload: JSON.stringify(body) } : {}),
  })
}

async function registered(hub: Hub, ana: Person) {
  const response = await post(hub, ana, '/api/clients', BODY)
  assert.equal(response.statusCode, 201)
  return Object(response.json()).client
}

function correct(hub: Hub, ana: Person, companyId: string, changes: object) {
  const { ownerEmail: _, ...data } = BODY
  return call(hub, ana, 'PUT', `/api/clients/${companyId}`, { ...data, revision: 0, ...changes })
}

test('corrigir: aguardando dá 200 com a revisão +1 e o nome novo no convite; revisão velha, 412 CLIENT_STALE; CNPJ de outro, 409 CLIENT_EXISTS; ativo, 409 CLIENT_ACTIVE', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA)
  const company = await registered(hub, ana)
  const invitationId = company.state.ownerInvitation.id
  const changes = { cnpj: '11222333000181', legalName: 'Razão Corrigida', name: 'Nome Corrigido' }
  const corrected = await correct(hub, ana, company.companyId, changes)
  assert.equal(corrected.statusCode, 200)
  assert.deepEqual(Object(corrected.json()).client, { ...company, ...changes, revision: 1 })
  const view = await hub.app.inject({ method: 'GET', url: `/api/invitations/${invitationId}` })
  assert.equal(Object(view.json()).invitation.company.name, 'Nome Corrigido')
  const stale = await correct(hub, ana, company.companyId, { legalName: 'Outra' })
  assert.deepEqual([stale.statusCode, codeOf(stale)], [412, 'CLIENT_STALE'])
  const other = await post(hub, ana, '/api/clients', { ...BODY, ownerEmail: 'edu@example.test' })
  const taken = await correct(hub, ana, Object(other.json()).client.companyId, changes)
  assert.deepEqual([taken.statusCode, codeOf(taken)], [409, 'CLIENT_EXISTS'])
  const davi = await personOn(hub, OWNER)
  assert.equal((await acceptInvitation(hub, davi, invitationId)).statusCode, 200)
  const active = await correct(hub, ana, company.companyId, { revision: 1 })
  assert.deepEqual([active.statusCode, codeOf(active)], [409, 'CLIENT_ACTIVE'])
  assert.deepEqual(
    await hub.test.asOwner(
      'select legal_name, revision from operations.client where company_id = $1',
      [company.companyId],
    ),
    [{ legal_name: 'Razão Corrigida', revision: 1 }],
  )
})

async function plant(hub: Hub, inviterId: string, index: number) {
  const companyId = id()
  const name = `Empresa ${String(index).padStart(2, '0')}`
  await hub.test.asOwner(
    `insert into auth.company (id, name, slug, created_at, attempt_key) values ($1, $2, $3, now(), $3)`,
    [companyId, name, randomUUID()],
  )
  await hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at,
      inviter_id, attempt_key) values ($1, $2, $3, 'owner', 'pending', now() + interval '1 day',
      now(), $4, $5)`,
    [id(), companyId, `dono${index}@example.test`, inviterId, randomUUID()],
  )
  const cnpj = `${String(index).padStart(12, '0')}00`
  await hub.test.asOwner(
    `insert into operations.client (company_id, cnpj, legal_name, attempt_key, registered_at)
      values ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [companyId, cnpj, `${name} Ltda`, randomUUID(), index],
  )
  return companyId
}

test('ler: a lista pagina 50 por token; o ativo traz só os donos; empresa sem cliente não aparece e dá 404; id malformado, 404', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA)
  const bruno = await personOn(hub, BRUNO)
  const carla = await personOn(hub, CARLA)
  const empty = Object((await call(hub, ana, 'GET', '/api/clients')).json())
  assert.deepEqual(empty, { clients: [], total: 0, next: { kind: 'END' } })
  const ids: string[] = []
  for (let index = 0; index < 51; index++) ids.push(await plant(hub, ana.id, index))
  await hub.test.asOwner('update auth.company set deleting_since = now() where id = $1', [ids[50]])
  const activeId = ids[0] ?? ''
  for (const [person, role] of [
    [bruno, 'owner'],
    [carla, 'member'],
  ] as const) {
    await hub.test.asOwner(
      `insert into auth.member (id, company_id, user_id, role, created_at) values ($1, $2, $3, $4, now())`,
      [id(), activeId, person.id, role],
    )
  }
  const first = Object((await call(hub, ana, 'GET', '/api/clients')).json())
  assert.equal(first.clients.length, 50)
  assert.equal(first.total, 51)
  assert.equal(first.next.kind, 'MORE')
  assert.equal(first.clients[0].state.kind, 'ACTIVE')
  assert.equal(first.clients[0].state.owners, undefined)
  assert.equal(first.clients[1].state.ownerInvitation.email, 'dono1@example.test')
  const second = Object(
    (await call(hub, ana, 'GET', `/api/clients?page=${first.next.page}`)).json(),
  )
  assert.deepEqual(
    [second.clients.map((shown: { companyId: string }) => shown.companyId), second.next],
    [[ids[50]], { kind: 'END' }],
  )
  assert.equal(second.total, 51)
  assert.equal(first.clients.length + second.clients.length, second.total)
  assert.equal(second.clients[0].state.kind, 'DELETING')
  const detail = Object((await call(hub, ana, 'GET', `/api/clients/${activeId}`)).json()).client
  assert.deepEqual(detail.state.owners, [{ name: BRUNO.name, email: BRUNO.email }])
  assert.match(detail.state.activeSince, /^\d{4}-\d{2}-\d{2}T/)
  const loose = id()
  await hub.test.asOwner(
    `insert into auth.company (id, name, slug, created_at, attempt_key) values ($1, 'Solta', $2, now(), $2)`,
    [loose, randomUUID()],
  )
  for (const url of [`/api/clients/${loose}`, '/api/clients/nao-e-um-id']) {
    const missing = await call(hub, ana, 'GET', url)
    assert.deepEqual([missing.statusCode, codeOf(missing)], [404, 'NOT_FOUND'], url)
  }
  const malformed = await call(hub, ana, 'GET', '/api/clients?page=x')
  assert.deepEqual([malformed.statusCode, codeOf(malformed)], [400, 'REQUEST_MALFORMED'])
})

/**
 * A test connection holds the company's row until `release`, so requests queue on it in the order
 * they are sent, and the race runs the same way every time.
 */
async function holdCompany(hub: Hub, companyId: string) {
  const holding = `select pg_sleep(60) -- ${companyId}`
  const holder = hub.test
    .asOwner(`begin; select id from auth.company where id = '${companyId}' for update; ${holding}`)
    .catch((error: unknown) => error)
  const asleep = `select count(*)::int as held from pg_stat_activity
    where query like '%${holding}' and state = 'active' and pid <> pg_backend_pid()`
  await until(
    async () => Object((await hub.test.asOwner(asleep))[0]).held > 0,
    'the holder took the company row',
  )
  return async () => {
    await hub.test.asOwner(`select pg_cancel_backend(pid) from pg_stat_activity
      where query like '%${holding}' and pid <> pg_backend_pid()`)
    await holder
  }
}

// The library marks the invitation accepted before it adds the member, so the accepted invitation
// decides, whichever of the two takes the company's lock first.
test('corrigir: contra o aceite que chega antes, 409 CLIENT_ACTIVE e o nome não muda; quem decide é o convite aceito', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA)
  const davi = await personOn(hub, OWNER)
  const company = await registered(hub, ana)
  const release = await holdCompany(hub, company.companyId)
  const accepted = acceptInvitation(hub, davi, company.state.ownerInvitation.id)
  await queued(hub.test, 1)
  const corrected = correct(hub, ana, company.companyId, { name: 'Nome Corrigido' })
  await queued(hub.test, 2)
  await release()
  assert.equal((await accepted).statusCode, 200)
  const refused = await corrected
  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'CLIENT_ACTIVE'])
  assert.deepEqual(await hub.test.asOwner('select name from auth.company'), [
    { name: 'Empresa Teste' },
  ])
})

test('corrigir: convite aceito sem membro ainda já é empresa ativa, 409 CLIENT_ACTIVE e o nome não muda', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA)
  const company = await registered(hub, ana)
  await hub.test.asOwner(`update auth.invitation set status = 'accepted' where id = $1`, [
    company.state.ownerInvitation.id,
  ])
  assert.deepEqual(await hub.test.asOwner('select count(*)::int as n from auth.member'), [{ n: 0 }])
  const refused = await correct(hub, ana, company.companyId, { name: 'Nome Corrigido' })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'CLIENT_ACTIVE'])
  assert.deepEqual(await hub.test.asOwner('select name from auth.company'), [
    { name: 'Empresa Teste' },
  ])
})

// The renewal queues on the company first and the correction second, the order that deadlocked
// when a correction took the operator's row before the company's (step 5's lock order).
test('corrigir: contra a renovação do convite de dono, os dois passam em fila, nunca 40P01', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA)
  const company = await registered(hub, ana)
  const { companyId } = company
  const release = await holdCompany(hub, companyId)
  const invitation = `/api/companies/${companyId}/invitations/${company.state.ownerInvitation.id}`
  const renewal = call(hub, ana, 'PUT', invitation, { revision: 0 })
  await queued(hub.test, 1)
  const correction = correct(hub, ana, companyId, { name: 'Nome Corrigido' })
  await queued(hub.test, 2)
  await release()
  const answers = await Promise.all([renewal, correction])
  assert.deepEqual(
    answers.map((answer) => [answer.statusCode, codeOf(answer)]),
    [
      [200, undefined],
      [200, undefined],
    ],
  )
})
