import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, PersonId } from '@conexus/contracts'
import { ANA_OWNER, BRUNO, CARLA, call, hubWithMail, personOn } from '../../testing/test-hub.ts'
import {
  acceptInvitation,
  changeRoleOf,
  codeOf,
  INVITE_MEMBER,
  LEAVE,
  libraryCall,
  memberOn,
  plantCompany,
  removeMemberOf,
} from './test-library.ts'
import { groupsOf, groupsSeenBy } from './test-teams.ts'

const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }
const EDU = { name: 'Edu Melo', email: 'edu@example.test' }
const IARA = { name: 'Iara Luz', email: 'iara@example.test' }

/** Ana owns the company; Bruno administers it, Carla develops, Davi and Edu are members. */
async function company(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'developer')
  const davi = await memberOn(hub, companyId, DAVI, 'member')
  const edu = await memberOn(hub, companyId, EDU, 'member')
  const groups = groupsOf(hub, companyId)
  function seen(person = ana) {
    return groupsSeenBy(hub, person, companyId)
  }
  /** The person invited with these groups accepts, with an account of their own. */
  async function arrive(by: typeof ana, role: string, teamId: string | string[]) {
    const invited = await libraryCall(hub, by, {
      method: 'POST',
      url: INVITE_MEMBER,
      body: { email: IARA.email, role, organizationId: companyId, teamId },
    })
    assert.equal(invited.statusCode, 200, invited.body)
    const person = await personOn(hub, IARA)
    const accepted = await acceptInvitation(hub, person, String(Object(invited.json()).id))
    assert.equal(accepted.statusCode, 200, accepted.body)
    // The library reissues the session's cookie when the invitation brought one group.
    const reissued = String(accepted.headers['set-cookie'] ?? '').split(';')[0]
    return { id: person.id, cookie: reissued || person.cookie }
  }
  async function rows() {
    return hub.test.asOwner(
      `select t.name, t.member_count, count(m.id)::int as rows from auth.team t
        left join auth.team_member m on m.team_id = t.id group by t.id order by t.name`,
    )
  }
  return { hub, ana, bruno, carla, davi, edu, companyId, groups, seen, arrive, rows }
}

test('só quem administra muda grupo; todo membro lê os grupos e quem está neles', async (t) => {
  const c = await company(t)
  const { ana, bruno, carla, davi, edu, groups, seen } = c
  const vendas = await groups.made(ana, 'Vendas')
  const loja = await groups.made(bruno, 'Loja')
  assert.equal((await groups.rename(bruno, loja, 'Lojas')).statusCode, 200)
  assert.equal((await groups.add(bruno, vendas, davi.id)).statusCode, 200)
  assert.equal((await groups.add(ana, vendas, edu.id)).statusCode, 200)
  const expected = [
    ['Lojas', []],
    ['Vendas', ['Davi Costa', 'Edu Melo']],
  ]
  for (const who of [ana, bruno, carla, davi]) assert.deepEqual(await seen(who), expected)

  for (const who of [carla, davi]) {
    for (const refused of [
      await groups.create(who, 'Minha'),
      await groups.rename(who, vendas, 'Minha'),
      await groups.remove(who, vendas),
      await groups.add(who, loja, who.id),
      await groups.take(who, vendas, edu.id),
    ]) {
      assert.equal(refused.statusCode, 403, refused.body)
    }
  }
  assert.deepEqual(await seen(), expected)

  assert.equal((await groups.take(bruno, vendas, edu.id)).statusCode, 200)
  assert.equal((await groups.remove(ana, loja)).statusCode, 200)
  assert.deepEqual(await seen(), [['Vendas', ['Davi Costa']]])
  const stranger = await personOn(c.hub, IARA)
  const outside = await call(c.hub, stranger, 'GET', `/api/companies/${c.companyId}/teams`)
  assert.deepEqual([outside.statusCode, codeOf(outside)], [404, 'NOT_FOUND'])
})

test('convidado entra no grupo', async (t) => {
  const c = await company(t)
  const vendas = await c.groups.made(c.ana, 'Vendas')
  const loja = await c.groups.made(c.ana, 'Loja')
  const iara = await c.arrive(c.bruno, 'member', [vendas, loja])
  assert.deepEqual(await c.seen(iara), [
    ['Loja', ['Iara Luz']],
    ['Vendas', ['Iara Luz']],
  ])
})

test('saída tira dos grupos, pela porta da biblioteca e pela de sair', async (t) => {
  const c = await company(t)
  const { hub, ana, davi, edu, companyId, groups } = c
  const vendas = await groups.made(ana, 'Vendas')
  const loja = await groups.made(ana, 'Loja')
  for (const person of [davi, edu]) {
    for (const team of [vendas, loja])
      assert.equal((await groups.add(ana, team, person.id)).statusCode, 200)
  }
  assert.equal((await removeMemberOf(hub, ana, companyId, davi.id)).statusCode, 200)
  const left = await libraryCall(hub, edu, {
    method: 'POST',
    url: LEAVE,
    body: { organizationId: companyId },
  })
  assert.equal(left.statusCode, 200, left.body)
  assert.deepEqual(await c.rows(), [
    { name: 'Loja', member_count: 0, rows: 0 },
    { name: 'Vendas', member_count: 0, rows: 0 },
  ])
})

test('duas vezes, uma linha', async (t) => {
  const c = await company(t)
  const vendas = await c.groups.made(c.ana, 'Vendas')
  const answers = await Promise.all([
    c.groups.add(c.ana, vendas, c.davi.id),
    c.groups.add(c.bruno, vendas, c.davi.id),
  ])
  assert.equal((await c.groups.add(c.ana, vendas, c.davi.id)).statusCode, 200)
  assert.ok(answers.some((answer) => answer.statusCode === 200))
  assert.deepEqual(await c.rows(), [{ name: 'Vendas', member_count: 1, rows: 1 }])
})

test('sem grupo padrão: a empresa nasce sem grupo e o último pode ser apagado', async (t) => {
  const c = await company(t)
  assert.deepEqual(await c.seen(), [])
  const only = await c.groups.made(c.ana, 'Vendas')
  const removed = await c.groups.remove(c.ana, only)
  assert.equal(removed.statusCode, 200, removed.body)
  assert.deepEqual(await c.seen(), [])
})

test('o grupo ativo da biblioteca: quem entrou por um grupo só não o apaga nesta sessão', async (t) => {
  const c = await company(t)
  const vendas = await c.groups.made(c.ana, 'Vendas')
  const iara = await c.arrive(c.ana, 'admin', vendas)
  assert.equal((await c.seen(iara)).length, 1)
  const own = await c.groups.remove(iara, vendas)
  assert.equal(own.statusCode, 403, own.body)
  assert.equal((await c.groups.remove(c.bruno, vendas)).statusCode, 200)
})

test('o limite é de 50 grupos, o número do plugin', async (t) => {
  const c = await company(t)
  await c.hub.test.asOwner(
    `insert into auth.team (id, company_id, name, created_at)
      select 'planted' || n, $1, 'g' || n, now() from generate_series(1, 49) n`,
    [c.companyId],
  )
  await c.groups.made(c.ana, 'Cinquenta')
  const over = await c.groups.create(c.ana, 'Cinquenta e um')
  assert.equal(codeOf(over), 'YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS', over.body)
})

test('o rebaixado perde a mão nos grupos', async (t) => {
  const c = await company(t)
  assert.equal(
    (await changeRoleOf(c.hub, c.ana, c.companyId, c.bruno.id, 'member')).statusCode,
    200,
  )
  assert.equal((await c.groups.create(c.bruno, 'Tarde')).statusCode, 403)
})

test('teamIdsOf diz os grupos da pessoa nesta empresa', async (t) => {
  const c = await company(t)
  const vendas = await c.groups.made(c.ana, 'Vendas')
  await c.groups.made(c.ana, 'Loja')
  assert.equal((await c.groups.add(c.ana, vendas, c.davi.id)).statusCode, 200)
  // Davi is also in a group of another company.
  const other = await plantCompany(c.hub.test, c.davi.id, 'Outra')
  await groupsOf(c.hub, other)
    .made(c.davi, 'Dela')
    .then((theirs) => groupsOf(c.hub, other).add(c.davi, theirs, c.davi.id))
  const companyId = CompanyId.parse(c.companyId)
  const personId = PersonId.parse(c.davi.id)
  const mine = await c.hub.identity.readAs({ personId, companyId }, 'readTeams', (tx) =>
    c.hub.identity.teamIdsOf(tx, companyId, personId),
  )
  assert.deepEqual(mine, [vendas])
})

test('a lista não nomeia quem não é membro, mesmo que sobre a linha no grupo', async (t) => {
  const c = await company(t)
  const vendas = await c.groups.made(c.ana, 'Vendas')
  const outsider = await personOn(c.hub, IARA)
  await c.hub.test.asOwner(
    `insert into auth.team_member (id, team_id, user_id, membership_key, created_at)
      values ('left-over', $1, $2, 'left-over', now())`,
    [vendas, outsider.id],
  )
  assert.deepEqual(await c.seen(), [['Vendas', []]])
})
