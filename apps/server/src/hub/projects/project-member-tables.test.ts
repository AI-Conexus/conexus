import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { TestDatabase } from '../../platform/test-database.ts'
import { createTestDatabase } from '../../platform/test-database.ts'

const A = CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAA')
const B = CompanyId.parse('companyBBBBBBBBBBBBBBBBBBBBBBBBB')
const ANA = PersonId.parse('person-a')
const BRUNO = PersonId.parse('person-b')
const CARLA = PersonId.parse('person-carla')
const DAVI = PersonId.parse('person-davi')
const IN_A = { kind: 'COMPANY', companyId: A, personId: ANA } as const
const IN_B = { kind: 'COMPANY', companyId: B, personId: BRUNO } as const
const PROJECT_A1 = 'projectA1AAAAAAAAAAAAAAAAAAAAAAA'
const PROJECT_A2 = 'projectA2AAAAAAAAAAAAAAAAAAAAAAA'
const PROJECT_B1 = 'projectB1BBBBBBBBBBBBBBBBBBBBBBB'

const SEED = `
  insert into auth."user"(id, name, email) values
    ('person-a', 'Ana', 'ana@example.test'), ('person-b', 'Bruno', 'bruno@example.test'),
    ('person-carla', 'Carla', 'carla@example.test'), ('person-davi', 'Davi', 'davi@example.test');
  insert into auth.company(id, name, slug, created_at, attempt_key) values
    ('${A}', 'Padaria Sol', 'key-a', now(), 'key-a'),
    ('${B}', 'Loja Lua', 'key-b', now(), 'key-b');
  insert into auth.member(id, company_id, user_id, role, created_at) values
    ('member-a', '${A}', 'person-a', 'owner', now()),
    ('member-b', '${B}', 'person-b', 'owner', now()),
    ('member-carla', '${A}', 'person-carla', 'developer', now()),
    ('member-davi', '${B}', 'person-davi', 'developer', now());
  insert into projects.project(id, company_id, name, attempt_key, created_at) values
    ('${PROJECT_A1}', '${A}', 'Encomendas', 'a1', now()),
    ('${PROJECT_A2}', '${A}', 'Estoque', 'a2', now()),
    ('${PROJECT_B1}', '${B}', 'Vendas', 'b1', now());`

async function seeded(t: Parameters<typeof createTestDatabase>[0]) {
  const { asOwner, database } = await createTestDatabase(t)
  await asOwner(SEED)
  return database
}

function inCompany(
  database: TestDatabase['database'],
  scope: typeof IN_A | typeof IN_B,
  statement: ReturnType<typeof sql>,
) {
  return database.command(scope, async (tx) => (await tx.execute(statement)).rows)
}

function place(project: string, company: string, person: string, creator = false) {
  return sql`insert into projects.project_member(company_id, project_id, person_id, creator)
    values (${company}, ${project}, ${person}, ${creator})`
}

function refusedWith(sqlstate: string) {
  return (error: unknown) => {
    assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
    assert.equal(error.cause.code, sqlstate)
    return true
  }
}

const PLACED = sql`select project_id, person_id from projects.project_member
  order by project_id, person_id`

test('catálogo: as colunas e as restrições de quem está no Projeto', async (t) => {
  const { asOwner } = await createTestDatabase(t)
  const columns = await asOwner(
    `select column_name || ' ' || data_type || ' ' || is_nullable as "column"
       from information_schema.columns
      where table_schema = 'projects' and table_name = 'project_member' order by ordinal_position`,
  )
  assert.deepEqual(
    columns.map((row) => row.column),
    [
      'company_id text NO',
      'project_id text NO',
      'person_id text NO',
      'creator boolean NO',
      'granted_at timestamp with time zone NO',
    ],
  )
  const constraints = await asOwner(
    `select conname as name, contype as type from pg_constraint
      where conrelid = 'projects.project_member'::regclass and contype <> 'n' order by conname`,
  )
  assert.deepEqual(constraints, [
    { name: 'project_member_company_id_person_id_fkey', type: 'f' },
    { name: 'project_member_company_id_project_id_fkey', type: 'f' },
    { name: 'project_member_pkey', type: 'p' },
  ])
})

test('quem está no Projeto: uma linha por pessoa, um criador por Projeto, só gente da empresa, cada empresa as suas', async (t) => {
  const database = await seeded(t)
  await inCompany(database, IN_A, place(PROJECT_A1, A, ANA, true))
  await inCompany(database, IN_A, place(PROJECT_A1, A, CARLA))
  await inCompany(database, IN_B, place(PROJECT_B1, B, DAVI, true))
  await inCompany(database, IN_A, place(PROJECT_A2, A, CARLA, true))
  for (const [statement, sqlstate] of [
    [place(PROJECT_A1, A, CARLA), '23505'],
    [place(PROJECT_A2, A, ANA, true), '23505'],
    [place(PROJECT_A2, A, DAVI), '23503'],
    [place(PROJECT_B1, A, CARLA), '23503'],
    [place(PROJECT_B1, B, BRUNO), '42501'],
  ] as const) {
    await assert.rejects(inCompany(database, IN_A, statement), refusedWith(sqlstate))
  }
  assert.deepEqual(await inCompany(database, IN_B, PLACED), [
    { project_id: PROJECT_B1, person_id: DAVI },
  ])
})

// A default of true meets the one-creator index, which `shareWith` ignores: nobody enters.
test('quem está no Projeto: a linha que não diz quem criou entra como de quem não criou', async (t) => {
  const database = await seeded(t)
  const placed = sql`insert into projects.project_member(company_id, project_id, person_id)
    values (${A}, ${PROJECT_A1}, ${CARLA}) returning creator`
  assert.deepEqual(await inCompany(database, IN_A, placed), [{ creator: false }])
})

test('quem está no Projeto: a empresa trava a linha e a apaga, e não muda quem é nem quem criou', async (t) => {
  const database = await seeded(t)
  await inCompany(database, IN_A, place(PROJECT_A1, A, CARLA))
  assert.deepEqual(
    await inCompany(database, IN_A, sql`select person_id from projects.project_member for share`),
    [{ person_id: CARLA }],
  )
  for (const statement of [
    sql`update projects.project_member set creator = true`,
    sql`update projects.project_member set person_id = ${ANA}`,
  ]) {
    await assert.rejects(inCompany(database, IN_A, statement), refusedWith('42501'))
  }
  await inCompany(database, IN_A, sql`delete from projects.project_member`)
  assert.deepEqual(await inCompany(database, IN_A, PLACED), [])
})

test('quem está no Projeto: a linha some com o Projeto e quando a pessoa sai da empresa', async (t) => {
  const database = await seeded(t)
  await inCompany(database, IN_A, place(PROJECT_A1, A, ANA, true))
  await inCompany(database, IN_A, place(PROJECT_A1, A, CARLA))
  await inCompany(database, IN_A, place(PROJECT_A2, A, CARLA, true))
  await inCompany(database, IN_A, sql`delete from projects.project where id = ${PROJECT_A1}`)
  assert.deepEqual(await inCompany(database, IN_A, PLACED), [
    { project_id: PROJECT_A2, person_id: CARLA },
  ])
  await inCompany(database, IN_A, sql`delete from auth.member where user_id = ${CARLA}`)
  assert.deepEqual(await inCompany(database, IN_A, PLACED), [])
})
