import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, InvitationId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { createTestDatabase } from '../../platform/test-database.ts'

const A = CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAA')
const B = CompanyId.parse('companyBBBBBBBBBBBBBBBBBBBBBBBBB')
const INVITATION = InvitationId.parse('invitationAAAAAAAAAAAAAAAAAAAAAA')
const IN_A = { kind: 'COMPANY', companyId: A, personId: PersonId.parse('person-a') } as const
const IN_B = { kind: 'COMPANY', companyId: B, personId: PersonId.parse('person-b') } as const
const INVITED = { kind: 'INVITATION', invitationId: INVITATION, personId: null } as const

const SEED = `
  insert into auth."user"(id, name, email) values
    ('person-a', 'Ana', 'ana@example.test'), ('person-b', 'Bruno', 'bruno@example.test');
  insert into auth.company(id, name, slug, created_at, attempt_key) values
    ('companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Padaria Sol', 'key-a', now(), 'key-a'),
    ('companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'Loja Lua', 'key-b', now(), 'key-b');
  insert into auth.member(id, company_id, user_id, role, created_at) values
    ('member-a', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'person-a', 'owner', now()),
    ('member-b', 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'person-b', 'owner', now());
  insert into projects.project(id, company_id, name, attempt_key, created_at, host_label) values
    ('projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Encomendas', 'a1', now(), 'encomendas--sol'),
    ('projectA2AAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Estoque', 'a2', now(), 'estoque--sol');
  insert into projects.app_invitation(id, company_id, project_id, email, role, status, expires_at,
    created_at, inviter_id, attempt_key) values
    ('invitationAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA',
      'projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'carla@example.test', 'vendedor', 'pending',
      now() + interval '1 day', now(), 'person-a', 'attempt-a');`

async function seeded(t: Parameters<typeof createTestDatabase>[0]) {
  const test = await createTestDatabase(t)
  await test.asOwner(SEED)
  return test
}

function readAs(
  database: Awaited<ReturnType<typeof seeded>>['database'],
  scope: typeof IN_A | typeof IN_B,
  query: ReturnType<typeof sql>,
) {
  return database.read(scope, async (tx) => (await tx.execute(query)).rows)
}

test('o convite de app: um aberto por empresa, endereço e Projeto, em qualquer caixa; o fechado não conta', async (t) => {
  const { asOwner } = await seeded(t)
  function invite(id: string, project: string, email: string, status = 'pending') {
    return asOwner(
      `insert into projects.app_invitation
         (id, company_id, project_id, email, role, status, expires_at, inviter_id, attempt_key)
       values ($1, '${A}', $2, $3, null, $4, now(), 'person-a', $1)`,
      [id, project, email, status],
    )
  }
  await invite('one', 'projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'dora@example.test')
  await invite('other', 'projectA2AAAAAAAAAAAAAAAAAAAAAAA', 'dora@example.test')
  await assert.rejects(invite('again', 'projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'Dora@Example.test'), {
    code: '23505',
  })
  await invite('closed', 'projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'dora@example.test', 'canceled')
  await assert.rejects(
    invite('odd', 'projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'eva@example.test', 'maybe'),
    { code: '23514' },
  )
})

test('o convite de app: a empresa lê os seus, o link lê o seu, e o Projeto apagado leva os convites', async (t) => {
  const { asOwner, database } = await seeded(t)
  const count = sql`select id from projects.app_invitation`
  assert.deepEqual(await readAs(database, IN_A, count), [{ id: INVITATION }])
  assert.deepEqual(await readAs(database, IN_B, count), [])
  assert.deepEqual(await database.read(INVITED, async (tx) => (await tx.execute(count)).rows), [
    { id: INVITATION },
  ])
  await asOwner(`delete from projects.project where id = 'projectA1AAAAAAAAAAAAAAAAAAAAAAA'`)
  assert.deepEqual(await readAs(database, IN_A, count), [])
})
