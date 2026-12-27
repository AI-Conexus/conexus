import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CAPACITY, FIXED_ROLES } from '@conexus/contracts'
import type { MailHub, Person } from '../../testing/test-hub.ts'
import {
  ANA_OWNER,
  BRUNO,
  CARLA,
  call,
  hubWithMail,
  INVITEE,
  id,
  personOn,
} from '../../testing/test-hub.ts'
import {
  acceptInvitation,
  CANCEL_INVITATION,
  codeOf,
  inviteMember,
  LIST_INVITATIONS,
  libraryCall,
  mailed,
  plantCompany,
} from './test-library.ts'

/** Ana owns Empresa Teste; Bruno is its administrator, Carla its member. */
async function companyOn(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const bruno = await personOn(hub, BRUNO)
  const carla = await personOn(hub, CARLA)
  const companyId = await plantCompany(hub.test, ana.id)
  for (const [person, role] of [
    [bruno, 'admin'],
    [carla, 'member'],
  ] as const) {
    await hub.test.asOwner(
      `insert into auth.member (id, company_id, user_id, role, created_at)
        values ($1, $2, $3, $4, now())`,
      [id(), companyId, person.id, role],
    )
  }
  function invite(by: Person, email: string, role = 'member', resend?: boolean) {
    return inviteMember(hub, by, { email, role, organizationId: companyId, resend })
  }
  return { hub, ana, bruno, carla, companyId, invite }
}

async function statuses(hub: MailHub, email = INVITEE) {
  const rows = await hub.test.asOwner(
    'select status from auth.invitation where email = $1 order by created_at, status',
    [email],
  )
  return rows.map((row) => row.status)
}

test('convidar: 200 com a linha da biblioteca, e o e-mail leva o endereço /invitations/{id}', async (t) => {
  const { hub, ana, invite } = await companyOn(t)
  const response = await invite(ana, 'Davi@Example.test', 'admin')
  assert.equal(response.statusCode, 200, response.body)
  const row = Object(response.json())
  assert.match(row.id, /^[A-Za-z0-9]{32}$/)
  assert.deepEqual([row.email, row.role, row.status], [INVITEE, 'admin', 'pending'])
  const days = (Date.parse(row.expiresAt) - Date.now()) / 86_400_000
  assert.ok(days > 1.99 && days <= 2, String(days))
  const [sent] = await mailed(hub)
  assert.equal(hub.mail.sent.length, 1)
  assert.equal(sent?.to, INVITEE)
  assert.equal(sent?.subject, 'Convite para Empresa Teste')
  assert.ok(sent?.text.includes(`https://hub.example.test/invitations/${row.id}`))
  assert.ok(sent?.html.includes('Ver convite'))
})

test('convidar: quem não tem invitation:create, 403, ou não é da empresa, 400, e nenhuma linha nem e-mail', async (t) => {
  const { hub, carla, companyId, invite } = await companyOn(t)
  const outsider = await personOn(hub, { name: 'Edu Melo', email: 'edu@example.test' })
  const byMember = await invite(carla, INVITEE)
  assert.equal(byMember.statusCode, 403)
  assert.equal(codeOf(byMember), 'YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION')
  const byOutsider = await inviteMember(hub, outsider, {
    email: INVITEE,
    role: 'member',
    organizationId: companyId,
  })
  assert.equal(byOutsider.statusCode, 400)
  assert.equal(codeOf(byOutsider), 'MEMBER_NOT_FOUND')
  assert.deepEqual(await statuses(hub), [])
  assert.deepEqual(hub.mail.sent, [])
})

test('convidar: o administrador pedindo dono, 403 da biblioteca; o dono convida dono', async (t) => {
  const { hub, ana, bruno, invite } = await companyOn(t)
  const refused = await invite(bruno, INVITEE, 'owner')
  assert.equal(refused.statusCode, 403)
  assert.equal(codeOf(refused), 'YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE')
  assert.deepEqual(await statuses(hub), [])
  assert.equal((await invite(ana, INVITEE, 'owner')).statusCode, 200)
})

test('os papéis oferecidos são os que a biblioteca aceita, papel a papel', async (t) => {
  const { hub, bruno, companyId, invite } = await companyOn(t)
  for (const role of FIXED_ROLES) {
    await hub.test.asOwner('update auth.member set role = $2 where user_id = $1', [bruno.id, role])
    const company = await call(hub, bruno, 'GET', `/api/companies/${companyId}`)
    const accepted = []
    for (const given of FIXED_ROLES) {
      const response = await invite(bruno, `${role}-${given}@example.test`, given)
      if (response.statusCode === 200) accepted.push(given)
    }
    assert.deepEqual(Object(company.json()).mayInviteAs, accepted, role)
  }
})

test('convidar quem já é membro, 400 USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', async (t) => {
  const { hub, ana, invite } = await companyOn(t)
  const refused = await invite(ana, BRUNO.email)
  assert.equal(refused.statusCode, 400)
  assert.equal(codeOf(refused), 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION')
  assert.deepEqual(await statuses(hub, BRUNO.email), [])
})

test('reenviar: resend mantém o convite aberto e manda o e-mail de novo; convidar outra vez cancela o anterior e deixa um só pending', async (t) => {
  const { hub, ana, invite } = await companyOn(t)
  const first = Object((await invite(ana, INVITEE, 'member')).json())
  const resent = await invite(ana, INVITEE, 'member', true)
  assert.equal(resent.statusCode, 200)
  assert.equal(Object(resent.json()).id, first.id)
  assert.equal((await mailed(hub, 2)).length, 2)
  const again = Object((await invite(ana, INVITEE, 'admin')).json())
  assert.notEqual(again.id, first.id)
  assert.deepEqual(await statuses(hub), ['canceled', 'pending'])
})

test('convidar de novo depois do prazo: o vencido, que ainda segura o índice, é cancelado e o novo nasce', async (t) => {
  const { hub, ana, invite } = await companyOn(t)
  const first = Object((await invite(ana, INVITEE)).json())
  await hub.test.asOwner(
    `update auth.invitation set expires_at = now() - interval '1 hour' where id = $1`,
    [first.id],
  )
  const again = await invite(ana, INVITEE)
  assert.equal(again.statusCode, 200, again.body)
  assert.notEqual(Object(again.json()).id, first.id)
  assert.deepEqual(await statuses(hub), ['canceled', 'pending'])
})

test('cancelar e listar: o administrador cancela; a lista é da biblioteca; o membro não cancela nem lista', async (t) => {
  const { hub, ana, bruno, carla, companyId, invite } = await companyOn(t)
  const row = Object((await invite(ana, INVITEE)).json())
  const url = `${LIST_INVITATIONS}?organizationId=${companyId}`
  const listed = await libraryCall(hub, bruno, { method: 'GET', url })
  assert.equal(listed.statusCode, 200)
  assert.deepEqual(
    Object.values(listed.json()).map((one) => Object(one).email),
    [INVITEE],
  )
  for (const refused of [
    await libraryCall(hub, carla, { method: 'GET', url }),
    await libraryCall(hub, carla, {
      method: 'POST',
      url: CANCEL_INVITATION,
      body: { invitationId: row.id },
    }),
  ]) {
    assert.equal(refused.statusCode, 403)
  }
  const canceled = await libraryCall(hub, bruno, {
    method: 'POST',
    url: CANCEL_INVITATION,
    body: { invitationId: row.id },
  })
  assert.equal(canceled.statusCode, 200)
  assert.deepEqual(await statuses(hub), ['canceled'])
})

test('aceitar: só o convidado, com o e-mail do convite, entra na empresa com o papel; o convite fica accepted', async (t) => {
  const { hub, ana, companyId, invite } = await companyOn(t)
  const row = Object((await invite(ana, INVITEE, 'admin')).json())
  const stranger = await personOn(hub, { name: 'Edu Melo', email: 'edu@example.test' })
  assert.equal((await acceptInvitation(hub, stranger, row.id)).statusCode, 403)
  const davi = await personOn(hub, { name: 'Davi Costa', email: INVITEE })
  const accepted = await acceptInvitation(hub, davi, row.id)
  assert.equal(accepted.statusCode, 200, accepted.body)
  assert.deepEqual(await statuses(hub), ['accepted'])
  assert.deepEqual(
    await hub.test.asOwner('select role from auth.member where company_id = $1 and user_id = $2', [
      companyId,
      davi.id,
    ]),
    [{ role: 'admin' }],
  )
})

test('aceitar um convite vencido ou cancelado: recusado, e ninguém entra', async (t) => {
  const { hub, ana, companyId, invite } = await companyOn(t)
  const davi = await personOn(hub, { name: 'Davi Costa', email: INVITEE })
  const row = Object((await invite(ana, INVITEE)).json())
  await hub.test.asOwner(
    `update auth.invitation set expires_at = now() - interval '1 hour' where id = $1`,
    [row.id],
  )
  assert.equal((await acceptInvitation(hub, davi, row.id)).statusCode, 400)
  const other = Object((await invite(ana, INVITEE)).json())
  await hub.test.asOwner(`update auth.invitation set status = 'canceled' where id = $1`, [other.id])
  assert.equal((await acceptInvitation(hub, davi, other.id)).statusCode, 400)
  assert.deepEqual(
    await hub.test.asOwner(
      'select count(*)::int as n from auth.member where company_id = $1 and user_id = $2',
      [companyId, davi.id],
    ),
    [{ n: 0 }],
  )
})

test('invitationLimit: com CAPACITY.openInvitations abertos, mais um é recusado com INVITATION_LIMIT_REACHED', async (t) => {
  const { hub, ana, companyId, invite } = await companyOn(t)
  await hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id)
      select md5(random()::text), $1, 'seed' || n || '@example.test', 'member', 'pending',
        now() + interval '1 day', now(), $2
      from generate_series(1, $3) as n`,
    [companyId, ana.id, CAPACITY.openInvitations],
  )
  const refused = await invite(ana, INVITEE)
  assert.equal(codeOf(refused), 'INVITATION_LIMIT_REACHED')
  assert.deepEqual(await statuses(hub), [])
})

test('ritmo: o 11º convite em 60 s do mesmo endereço de rede é 429 sem corpo de código', async (t) => {
  const { hub, ana, companyId } = await companyOn(t)
  const address = '198.51.100.7'
  for (let attempt = 1; attempt <= 10; attempt++) {
    const sent = await inviteMember(
      hub,
      ana,
      { email: `pessoa${attempt}@example.test`, role: 'member', organizationId: companyId },
      address,
    )
    assert.equal(sent.statusCode, 200, `convite ${attempt}`)
  }
  const eleventh = await inviteMember(
    hub,
    ana,
    { email: 'pessoa11@example.test', role: 'member', organizationId: companyId },
    address,
  )
  assert.equal(eleventh.statusCode, 429)
  assert.equal(codeOf(eleventh), undefined)
  assert.deepEqual(await statuses(hub, 'pessoa11@example.test'), [])
})
