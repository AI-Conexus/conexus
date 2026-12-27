import assert from 'node:assert/strict'
import { CompanyId, InvitationId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { createTestDatabase } from '../../platform/test-database.ts'

export const A = CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAA')
export const B = CompanyId.parse('companyBBBBBBBBBBBBBBBBBBBBBBBBB')
export const ANA = PersonId.parse('person-a')
export const BRUNO = PersonId.parse('person-b')
export const CARLA = PersonId.parse('person-carla')
export const DAVI = PersonId.parse('person-davi')
export const INVITATION = InvitationId.parse('invitationAAAAAAAAAAAAAAAAAAAAAA')

const SEED = `
  insert into auth."user"(id, name, email) values
    ('person-a', 'Ana', 'ana@example.test'), ('person-b', 'Bruno', 'bruno@example.test'),
    ('person-carla', 'Carla', 'carla@example.test'), ('person-davi', 'Davi', 'davi@example.test');
  insert into auth.company(id, name, slug, created_at, attempt_key) values
    ('companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Padaria Sol', 'key-a', now(), 'key-a'),
    ('companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'Loja Lua', 'key-b', now(), 'key-b');
  insert into auth.member(id, company_id, user_id, role, created_at) values
    ('member-a', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'person-a', 'owner', now()),
    ('member-b', 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'person-b', 'owner', now());
  insert into projects.project(id, company_id, name, attempt_key, created_at, host_label) values
    ('projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Encomendas', 'a1', now(), 'encomendas--sol'),
    ('projectA2AAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Estoque', 'a2', now(), 'estoque--sol'),
    ('projectB1BBBBBBBBBBBBBBBBBBBBBBB', 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'Vendas', 'b1', now(), 'vendas--lua');
  insert into projects.app_invitation(id, company_id, project_id, email, role, status, expires_at,
    created_at, inviter_id, attempt_key) values
    ('invitationAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA',
      'projectA1AAAAAAAAAAAAAAAAAAAAAAA', 'carla@example.test', 'vendedor', 'pending',
      now() + interval '1 day', now(), 'person-a', 'attempt-a');`

export function grant(
  project: string,
  company: string,
  person: string,
  role: string | null = 'vendedor',
) {
  return sql`insert into projects.app_access(company_id, project_id, person_id, role)
    values (${company}, ${project}, ${person}, ${role})`
}

export function refusedWith(sqlstate: string) {
  return (error: unknown) => {
    assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
    assert.equal(error.cause.code, sqlstate)
    return true
  }
}

export const IN_A = { kind: 'COMPANY', companyId: A, personId: ANA } as const
export const IN_B = { kind: 'COMPANY', companyId: B, personId: BRUNO } as const
export const INVITED = { kind: 'INVITATION', invitationId: INVITATION, personId: null } as const

export async function seeded(t: Parameters<typeof createTestDatabase>[0]) {
  const test = await createTestDatabase(t)
  await test.asOwner(SEED)
  return test
}

export async function appsOfPerson(
  database: Awaited<ReturnType<typeof seeded>>['database'],
  person: PersonId,
) {
  const rows = await database.installationRead(
    async (tx) =>
      (
        await tx.execute(
          sql`select * from projects.apps_of_person(${person}) order by project_name`,
        )
      ).rows,
  )
  return rows.map((row) => ({
    projectName: row.project_name,
    companyName: row.company_name,
    hostLabel: row.host_label,
  }))
}

export function readAs(
  database: Awaited<ReturnType<typeof seeded>>['database'],
  scope: typeof IN_A | typeof IN_B,
  query: ReturnType<typeof sql>,
) {
  return database.read(scope, async (tx) => (await tx.execute(query)).rows)
}
