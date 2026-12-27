import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { CompanyId, PersonId, QUERY_SQL_MAX } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { createTestDatabase } from '../../platform/test-database.ts'

const A = CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAAAAA'.slice(0, 32))
const B = CompanyId.parse('companyBBBBBBBBBBBBBBBBBBBBBBBBBBBB'.slice(0, 32))
const ANA = PersonId.parse('person-ana')
const BIA = PersonId.parse('person-bia')
const ANA_IN_A = { kind: 'COMPANY', companyId: A, personId: ANA } as const
const BIA_IN_A = { kind: 'COMPANY', companyId: A, personId: BIA } as const
const ANA_IN_B = { kind: 'COMPANY', companyId: B, personId: ANA } as const
const NO_ONE_IN_A = { kind: 'COMPANY', companyId: A, personId: null } as const

/** Two companies, Ana in both and Bia in the first, a saved query of each of the three; Ana's two are shared. */
async function seeded(t: Parameters<typeof createTestDatabase>[0]) {
  const test = await createTestDatabase(t)
  for (const [id, name] of [
    [ANA, 'Ana'],
    [BIA, 'Bia'],
  ]) {
    await test.asOwner('insert into auth.user (id, name, email) values ($1, $2, $3)', [
      id,
      name,
      `${id}@example.test`,
    ])
  }
  for (const [company, nickname] of [
    [A, 'empresa-a'],
    [B, 'empresa-b'],
  ]) {
    await test.asOwner(
      `insert into auth.company (id, name, slug, created_at, attempt_key, nickname)
        values ($1, $1, $1, now(), $1, $2)`,
      [company, nickname],
    )
  }
  for (const [company, person] of [
    [A, ANA],
    [A, BIA],
    [B, ANA],
  ]) {
    await test.asOwner(
      `insert into auth.member (id, company_id, user_id, role, created_at)
        values ($1, $2, $3, 'owner', now())`,
      [randomUUID(), company, person],
    )
    await test.asOwner(
      `insert into saved_queries.saved_query (id, company_id, person_id, name, sql, created_at, shared)
        values ($1, $2, $3, 'Vendas por vendedor', 'select 1', now(), $4)`,
      [randomUUID(), company, person, person === ANA],
    )
  }
  return test
}

/** The database refuses with 42501, the error behind the Failure the module throws. */
function refused(error: unknown) {
  assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
  assert.equal(error.cause.code, '42501')
  return true
}

type Seeded = Awaited<ReturnType<typeof seeded>>

function readBy(
  database: Seeded['database'],
  scope: typeof ANA_IN_A | typeof BIA_IN_A | typeof ANA_IN_B | typeof NO_ONE_IN_A,
) {
  return database.read(
    scope,
    async (tx) =>
      (
        await tx.execute(
          sql`select person_id, company_id from saved_queries.saved_query order by person_id`,
        )
      ).rows,
  )
}

function everyRow(test: Seeded) {
  return test.asOwner(
    'select company_id, person_id from saved_queries.saved_query order by company_id, person_id',
  )
}

function insertOf(company: string, person: string, shared = false) {
  return sql`insert into saved_queries.saved_query (id, company_id, person_id, name, sql, created_at, shared)
    values (${randomUUID()}, ${company}, ${person}, 'Outra', 'select 2', now(), ${shared})`
}

test('a linha de outra pessoa: cada uma lê as suas e as da empresa, grava e apaga só as suas, na sua empresa; nada muda uma linha', async (t) => {
  const test = await seeded(t)
  const { database } = test
  assert.deepEqual(await readBy(database, ANA_IN_A), [{ person_id: ANA, company_id: A }])
  assert.deepEqual(await readBy(database, BIA_IN_A), [
    { person_id: ANA, company_id: A },
    { person_id: BIA, company_id: A },
  ])
  assert.deepEqual(await readBy(database, ANA_IN_B), [{ person_id: ANA, company_id: B }])
  assert.deepEqual(
    await readBy(database, NO_ONE_IN_A),
    [{ person_id: ANA, company_id: A }],
    'no person: only the shared',
  )

  for (const [company, person] of [
    [A, ANA],
    [B, BIA],
  ] as const) {
    for (const shared of [false, true]) {
      await assert.rejects(
        database.command(BIA_IN_A, (tx) => tx.execute(insertOf(company, person, shared))),
        refused,
      )
    }
  }
  await assert.rejects(
    database.command(ANA_IN_A, (tx) =>
      tx.execute(sql`update saved_queries.saved_query set name = 'Outro nome'`),
    ),
    refused,
  )

  const deleted = await database.command(BIA_IN_A, (tx) =>
    tx.execute(sql`delete from saved_queries.saved_query returning person_id`),
  )
  assert.deepEqual(deleted.rows, [{ person_id: BIA }], 'só a dela')
  assert.deepEqual(await everyRow(test), [
    { company_id: A, person_id: ANA },
    { company_id: B, person_id: ANA },
  ])

  await database.command(BIA_IN_A, (tx) => tx.execute(insertOf(A, BIA)))
  assert.deepEqual(await readBy(database, BIA_IN_A), [
    { person_id: ANA, company_id: A },
    { person_id: BIA, company_id: A },
  ])
})

test('o nome tem de 1 a 80 caracteres sem espaço nas pontas, e a consulta cabe no limite da leitura', async (t) => {
  const { asOwner } = await seeded(t)
  function insert(name: string, query: string) {
    return asOwner(
      `insert into saved_queries.saved_query (id, company_id, person_id, name, sql, created_at)
        values ($1, $2, $3, $4, $5, now())`,
      [randomUUID(), A, ANA, name, query],
    )
  }
  for (const name of ['', ' Vendas', 'Vendas ', 'n'.repeat(81)]) {
    await assert.rejects(insert(name, 'select 1'), { constraint: 'saved_query_name' })
  }
  for (const query of ['', 's'.repeat(QUERY_SQL_MAX + 1)]) {
    await assert.rejects(insert('Vendas', query), { constraint: 'saved_query_sql' })
  }
  await insert('n', 's')
  await insert('n'.repeat(80), 's'.repeat(QUERY_SQL_MAX))
  await insert('n', 'select 1\n')
})

test('a consulta sai com a pessoa que deixa a empresa, e com a empresa apagada', async (t) => {
  const test = await seeded(t)
  await test.asOwner('delete from auth.member where company_id = $1 and user_id = $2', [A, ANA])
  assert.deepEqual(await everyRow(test), [
    { company_id: A, person_id: BIA },
    { company_id: B, person_id: ANA },
  ])
  await test.asOwner('delete from auth.member where company_id = $1', [B])
  await test.asOwner('delete from auth.company where id = $1', [B])
  assert.deepEqual(await everyRow(test), [{ company_id: A, person_id: BIA }])
})
