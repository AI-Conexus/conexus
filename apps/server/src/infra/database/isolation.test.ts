import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, InvitationId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { TestDatabase } from '../../testing/test-database.ts'
import { createTestDatabase, withRoleLock } from '../../testing/test-database.ts'

// Two companies with a person of each, one of both and one of none, and a Projeto, an app
// invitation and a client of each, written as the owner: the rows every check below reads through a
// scope, unfiltered (decision 0039, B1 to B5). The library's tables in auth.* hold no row policy
// (card auth-do-zero, U2); the company's data keeps its own (criterion 12).
const A = CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAA')
const B = CompanyId.parse('companyBBBBBBBBBBBBBBBBBBBBBBBBB')
const ANA = PersonId.parse('person-a')
const BRUNO = PersonId.parse('person-b')
const CARLA = PersonId.parse('person-ab')
const OPERATOR = PersonId.parse('person-op')
const INVITATION_B = InvitationId.parse('invitationBBBBBBBBBBBBBBBBBBBBBB')

const SEED = `
  insert into auth."user"(id, name, email) values
    ('person-a', 'Ana', 'ana@example.test'), ('person-b', 'Bruno', 'bruno@example.test'),
    ('person-ab', 'Carla', 'carla@example.test'), ('person-none', 'Davi', 'davi@example.test');
  insert into auth."user"(id, name, email, role) values
    ('person-op', 'Operadora', 'op@example.test', 'admin');
  insert into auth.company(id, name, slug, created_at, attempt_key) values
    ('companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Empresa A', 'key-a', now(), 'key-a'),
    ('companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'Empresa B', 'key-b', now(), 'key-b');
  insert into projects.project(id, company_id, name, attempt_key, created_at) values
    ('project-a', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'Pedidos A', 'key-a', now()),
    ('project-b', 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'Pedidos B', 'key-b', now());
  insert into projects.app_invitation(id, company_id, project_id, email, status, expires_at,
    inviter_id, attempt_key) values
    ('invitationAAAAAAAAAAAAAAAAAAAAAA', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', 'project-a', 'erin@example.test',
      'pending', now() + interval '1 day', 'person-a', 'attempt-a'),
    ('invitationBBBBBBBBBBBBBBBBBBBBBB', 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'project-b', 'davi@example.test',
      'pending', now() + interval '1 day', 'person-b', 'attempt-b');
  insert into operations.client(company_id, cnpj, legal_name, attempt_key, registered_at) values
    ('companyAAAAAAAAAAAAAAAAAAAAAAAAA', '11222333000181', 'A Ltda', 'key-a', now()),
    ('companyBBBBBBBBBBBBBBBBBBBBBBBBB', '11444777000161', 'B Ltda', 'key-b', now());`

type Database = TestDatabase['database']
type Scope = Parameters<Database['read']>[0]
type CommandTx = Parameters<Parameters<Database['command']>[1]>[0]

async function seeded(t: TestContext): Promise<TestDatabase> {
  const test = await createTestDatabase(t)
  await test.asOwner(SEED)
  return test
}

function inA(personId: PersonId): Scope {
  return { kind: 'COMPANY', companyId: A, personId }
}

const PROJECTS = sql`select coalesce(array_agg(id order by id), '{}') as ids from projects.project`

async function idsOf(tx: Pick<CommandTx, 'execute'>, statement: ReturnType<typeof sql>) {
  return (await tx.execute(statement)).rows[0]?.ids
}

/** Every company row a transaction sees, by table, with no filter of ours. */
async function everything(tx: Pick<CommandTx, 'execute'>) {
  return {
    projects: await idsOf(tx, PROJECTS),
    invitations: await idsOf(
      tx,
      sql`select coalesce(array_agg(id order by id), '{}') as ids from projects.app_invitation`,
    ),
  }
}

function refusedWith(sqlstate: string) {
  return (error: unknown) => {
    assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
    assert.equal(error.cause.code, sqlstate)
    return true
  }
}

async function backendOf(tx: Pick<CommandTx, 'execute'>): Promise<number> {
  return Number((await tx.execute(sql`select pg_backend_pid()::int as pid`)).rows[0]?.pid)
}

test('sem contexto: um papel de escopo lê zero e não grava, também no segundo uso da conexão', async (t) => {
  const { database } = await seeded(t)
  const first = await database.read(inA(ANA), backendOf)
  for (const role of ['hub_company', 'hub_invitation', 'hub_operator']) {
    const [backend, seen] = await database.installation(async (tx) => {
      await tx.execute(sql.raw(`set local role ${role}`))
      return [await backendOf(tx), await idsOf(tx, PROJECTS)]
    })
    assert.equal(backend, first, 'the same connection, after a scoped transaction')
    assert.deepEqual(seen, [], role)
  }
  await assert.rejects(
    database.installation(async (tx) => {
      await tx.execute(sql`set local role hub_company`)
      await tx.execute(sql`insert into projects.app_invitation(id, company_id, project_id, email,
        status, expires_at, inviter_id, attempt_key) values ('planted', 'companyAAAAAAAAAAAAAAAAAAAAAAAAA',
        'project-a', 'x@example.test', 'pending', now(), 'person-a', 'planted')`)
    }),
    refusedWith('42501'),
  )
})

test('positivo: cada pessoa lê e grava a sua empresa; quem está nas duas vê só a do contexto', async (t) => {
  const { database } = await seeded(t)
  const ofA = await database.read(inA(ANA), everything)
  assert.deepEqual(ofA, {
    projects: ['project-a'],
    invitations: ['invitationAAAAAAAAAAAAAAAAAAAAAA'],
  })
  const ofB = await database.read({ kind: 'COMPANY', companyId: B, personId: CARLA }, everything)
  assert.deepEqual(ofB, {
    projects: ['project-b'],
    invitations: ['invitationBBBBBBBBBBBBBBBBBBBBBB'],
  })
  const renewed = await database.command(inA(CARLA), (tx) =>
    tx.execute(sql`update projects.app_invitation set revision = revision + 1 returning id`),
  )
  assert.deepEqual(renewed.rows, [{ id: 'invitationAAAAAAAAAAAAAAAAAAAAAA' }])
})

test('filtro esquecido: no contexto A, junções e a âncora da página não trazem linha de B', async (t) => {
  const { database } = await seeded(t)
  const [joined, anchor] = await database.read(inA(ANA), async (tx) => {
    const rows = await tx.execute(sql`select p.name, i.email from projects.app_invitation i
      join projects.project p on p.id = i.project_id order by i.email`)
    const page = await tx.execute(sql`select id from projects.project
      where (company_id, id) > ('companyBBBBBBBBBBBBBBBBBBBBBBBBB', '') order by id`)
    return [rows.rows, page.rows]
  })
  assert.deepEqual(joined, [{ name: 'Pedidos A', email: 'erin@example.test' }])
  assert.deepEqual(anchor, [])
  await assert.rejects(
    database.read(inA(ANA), (tx) => tx.execute(sql`select company_id from operations.client`)),
    refusedWith('42501'),
  )
  const link = await database.read(
    { kind: 'INVITATION', invitationId: INVITATION_B, personId: null },
    everything,
  )
  assert.deepEqual(link, {
    projects: ['project-b'],
    invitations: ['invitationBBBBBBBBBBBBBBBBBBBBBB'],
  })
})

test('escrita: no contexto A, gravar em B é recusado e UPDATE ou DELETE sem filtro não mudam B', async (t) => {
  const { database, asOwner } = await seeded(t)
  function write(statement: ReturnType<typeof sql>) {
    return database.command(inA(ANA), (tx) => tx.execute(statement))
  }
  await assert.rejects(
    write(sql`insert into projects.app_invitation(id, company_id, project_id, email, status,
      expires_at, inviter_id, attempt_key) values ('planted', 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', 'project-b',
      'x@example.test', 'pending', now(), 'person-a', 'planted')`),
    refusedWith('42501'),
  )
  await assert.rejects(
    write(
      sql`update projects.app_invitation set company_id = 'companyBBBBBBBBBBBBBBBBBBBBBBBBB' where id = 'invitationAAAAAAAAAAAAAAAAAAAAAA'`,
    ),
    refusedWith('42501'),
  )
  const changed = await write(sql`update projects.app_invitation set role = 'admin' returning id`)
  assert.deepEqual(changed.rows, [{ id: 'invitationAAAAAAAAAAAAAAAAAAAAAA' }])
  await assert.rejects(write(sql`delete from projects.app_invitation`), refusedWith('42501'))
  const deleted = await write(sql`delete from projects.project returning id`)
  assert.deepEqual(deleted.rows, [{ id: 'project-a' }])
  assert.deepEqual(await asOwner(`select id from projects.project order by id`), [
    { id: 'project-b' },
  ])
  assert.deepEqual(
    await asOwner(`select id, company_id, role from projects.app_invitation order by id`),
    [{ id: 'invitationBBBBBBBBBBBBBBBBBBBBBB', company_id: B, role: null }],
  )
})

test('operador sem papel: em OPERATOR, quem não é administrador, ou sem pessoa, lê zero e não grava', async (t) => {
  const { database, asOwner } = await seeded(t)
  const clients = sql`select coalesce(array_agg(company_id order by company_id), '{}') as ids
    from operations.client`
  async function seen(tx: Pick<CommandTx, 'execute'>) {
    return { projects: await idsOf(tx, PROJECTS), clients: await idsOf(tx, clients) }
  }
  for (const personId of [ANA, PersonId.parse('nobody')]) {
    const scope: Scope = { kind: 'OPERATOR', personId, companyId: A }
    assert.deepEqual(await database.read(scope, seen), { projects: [], clients: [] }, personId)
    const changed = await database.command(scope, (tx) =>
      tx.execute(sql`update operations.client set legal_name = 'Outra' returning company_id`),
    )
    assert.deepEqual(changed.rows, [], personId)
    await assert.rejects(
      database.command(scope, (tx) =>
        tx.execute(sql`insert into operations.client(company_id, cnpj, legal_name, attempt_key,
          registered_at) values ('planted', '11222333000181', 'Plantada', 'planted', now())`),
      ),
      refusedWith('42501'),
    )
  }
  const operated = await database.read(
    { kind: 'OPERATOR', personId: OPERATOR, companyId: null },
    seen,
  )
  assert.deepEqual(operated, { projects: [], clients: [A, B] })
  assert.deepEqual(
    await asOwner(`select count(*)::int as renamed from operations.client
    where legal_name = 'Outra'`),
    [{ renamed: 0 }],
  )
  // The administrator in A's scope reads and deletes A's Projeto alone, with no filter written.
  const inOperatedA: Scope = { kind: 'OPERATOR', personId: OPERATOR, companyId: A }
  const touched = await database.command(inOperatedA, async (tx) => ({
    read: await idsOf(tx, PROJECTS),
    deleted: (
      await tx.execute(sql`delete from projects.project where id <> 'project-a' returning id`)
    ).rows,
  }))
  assert.deepEqual(touched, { read: ['project-a'], deleted: [] })
  assert.deepEqual(await asOwner('select id from projects.project order by id'), [
    { id: 'project-a' },
    { id: 'project-b' },
  ])
})

test('conexão reciclada: A, B e sem contexto, com commit, rollback e savepoint, não deixam contexto', async (t) => {
  const { database, asOwner } = await seeded(t)
  const settings = sql`select current_user as role,
    current_setting('conexus.company_id', true) as company,
    current_setting('conexus.person_id', true) as person`
  const backends = new Set<number>()
  const seen: unknown[] = []
  async function look(tx: CommandTx) {
    backends.add(await backendOf(tx))
    seen.push((await tx.execute(settings)).rows[0])
  }
  await database.command(inA(ANA), look)
  await assert.rejects(
    database.command({ kind: 'COMPANY', companyId: B, personId: BRUNO }, async (tx) => {
      await look(tx)
      // The library's nested transaction is a savepoint on the same connection.
      await tx.transaction(async (nested) => {
        seen.push((await nested.execute(settings)).rows[0])
        throw new Error('rolled back')
      })
    }),
  )
  await database.installation(look)
  assert.equal(backends.size, 1, 'one connection served the three')
  assert.deepEqual(seen, [
    { role: 'hub_company', company: 'companyAAAAAAAAAAAAAAAAAAAAAAAAA', person: 'person-a' },
    { role: 'hub_company', company: 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', person: 'person-b' },
    { role: 'hub_company', company: 'companyBBBBBBBBBBBBBBBBBBBBBBBBB', person: 'person-b' },
    { role: 'hub_runtime', company: '', person: '' },
  ])
  // A membership belongs to the whole server, so it is taken and given back inside the lock.
  let ran = false
  await withRoleLock(async () => {
    await asOwner('revoke hub_invitation from hub_runtime')
    try {
      await assert.rejects(
        database.read(
          { kind: 'INVITATION', invitationId: INVITATION_B, personId: ANA },
          async () => {
            ran = true
          },
        ),
        (error: unknown) => {
          assert.ok(error instanceof Error && 'code' in error)
          assert.equal(error.code, 'INTERNAL_UNEXPECTED')
          return true
        },
      )
    } finally {
      await asOwner('grant hub_invitation to hub_runtime with inherit false, set true')
    }
  })
  assert.equal(ran, false, 'nothing runs outside its scope')
})
