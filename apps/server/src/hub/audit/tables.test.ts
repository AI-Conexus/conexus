import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDatabase } from '../../platform/test-database.ts'

async function companyWithRecord(t: Parameters<typeof createTestDatabase>[0]) {
  const { asOwner } = await createTestDatabase(t)
  await asOwner(`insert into auth.company (id, name, slug, created_at, attempt_key)
    values ('c1', 'Um', 'k1', now(), 'k1')`)
  function add(kind: string, actorKind: string) {
    return asOwner(
      `insert into audit.admin_entry (id, company_id, actor_id, actor_kind, kind, detail)
       values (gen_random_uuid(), 'c1', 'p1', $1, $2, '{}')`,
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

test('registro de administração: as linhas saem com a empresa', async (t) => {
  const { asOwner, add } = await companyWithRecord(t)
  await add('MEMBER_REMOVED', 'MEMBER')
  await asOwner(`delete from auth.company where id = 'c1'`)
  assert.deepEqual(await asOwner('select id from audit.admin_entry'), [])
})
