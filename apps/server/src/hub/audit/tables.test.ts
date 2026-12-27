import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADMIN_ENTRY_KINDS } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { createTestDatabase } from '../../platform/test-database.ts'

async function companyWithRecord(t: Parameters<typeof createTestDatabase>[0]) {
  const { asOwner } = await createTestDatabase(t)
  await asOwner(`insert into auth.company (id, name, slug, created_at, attempt_key)
    values ('c1', 'Um', 'k1', now(), 'k1')`)
  function add(kind: string, actorKind: string) {
    return asOwner(
      `insert into audit.admin_entry (id, company_id, actor_id, actor_name, actor_kind, kind, subject_name, detail)
       values (gen_random_uuid(), 'c1', 'p1', 'Ana', $1, $2, null, '{}')`,
      [actorKind, kind],
    )
  }
  return { asOwner, add }
}

test('registro de administração: o banco recusa o ato e o tipo de quem agiu fora das listas', async (t) => {
  const { add } = await companyWithRecord(t)
  await add('MEMBER_REMOVED', 'MEMBER')
  await assert.rejects(add('SOMETHING_ELSE', 'MEMBER'), {
    code: '23514',
    constraint: 'admin_entry_kind',
  })
  await assert.rejects(add('MEMBER_REMOVED', 'SOMEBODY'), {
    code: '23514',
    constraint: 'admin_entry_actor_kind',
  })
})

test('registro de administração: o banco aceita cada ato da lista e recusa o de passar o app, que saiu', async (t) => {
  const { add } = await companyWithRecord(t)
  for (const kind of ADMIN_ENTRY_KINDS) await add(kind, 'MEMBER')
  await assert.rejects(add('APP_REASSIGNED', 'MEMBER'), {
    code: '23514',
    constraint: 'admin_entry_kind',
  })
})

// The grant is planted in this test's own database, so the policy is what answers.
test('registro de administração: como operador, só o administrador da instalação grava, e só na empresa do escopo', async (t) => {
  const { database, asOwner } = await createTestDatabase(t)
  await asOwner(`
    insert into auth.user (id, name, email, role)
      values ('adm', 'Ana', 'ana@example.test', 'admin'), ('plain', 'Bia', 'bia@example.test', 'user');
    insert into auth.company (id, name, slug, created_at, attempt_key)
      values ('c1', 'Um', 'k1', now(), 'k1'), ('c2', 'Dois', 'k2', now(), 'k2');
    grant usage on schema audit to hub_operator;
    grant insert on audit.admin_entry to hub_operator`)
  function addAsOperator(personId: string, scopeCompany: string) {
    return database.installation(async (tx) => {
      await tx.execute(sql`set local role hub_operator`)
      await tx.execute(sql`select set_config('conexus.person_id', ${personId}, true),
        set_config('conexus.company_id', ${scopeCompany}, true)`)
      await tx.execute(
        sql`insert into audit.admin_entry (id, company_id, actor_id, actor_name, actor_kind, kind, subject_name, detail)
          values (gen_random_uuid(), 'c1', ${personId}, 'Conexus', 'OPERATOR', 'MEMBER_REMOVED', null, '{}')`,
      )
    })
  }
  await addAsOperator('adm', 'c1')
  function refused(error: unknown) {
    assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
    assert.equal(error.cause.code, '42501')
    return true
  }
  await assert.rejects(addAsOperator('plain', 'c1'), refused, 'não é administrador')
  await assert.rejects(addAsOperator('adm', 'c2'), refused, 'escopo de outra empresa')
  assert.deepEqual(await asOwner('select actor_id from audit.admin_entry'), [{ actor_id: 'adm' }])
})

test('registro de administração: as linhas saem com a empresa', async (t) => {
  const { asOwner, add } = await companyWithRecord(t)
  await add('MEMBER_REMOVED', 'MEMBER')
  await asOwner(`delete from auth.company where id = 'c1'`)
  assert.deepEqual(await asOwner('select id from audit.admin_entry'), [])
})
