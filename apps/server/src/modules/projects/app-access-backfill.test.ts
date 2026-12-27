import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { memberOn, removeMemberOf } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import { call, personOn } from '../../testing/test-hub.ts'
import { appCompany } from './test-app-company.ts'

// Decision F4: who is on each published app's list from the day the list decides who opens it.
const BACKFILL = readFile(
  new URL('../../../migrations/20261201061254_app_access_backfill/migration.sql', import.meta.url),
  'utf8',
)

type AppCompany = Awaited<ReturnType<typeof appCompany>>

/** The two signals of use F4 reads, written as the Hub keeps them: a data read and an app session. */
function signalsIn({ hub, companyId, projectId }: AppCompany) {
  function read(who: Person, agent: string, project = projectId) {
    return hub.test.asOwner(
      `insert into data.data_read (id, company_id, at, person_id, agent, project_id, verb, tables, outcome, ms)
        values (gen_random_uuid(), $1, now(), $2, $3, $4, 'SAMPLE', '{}', 'OK', 1)`,
      [companyId, who.id, agent, project],
    )
  }
  function session(who: Person, hostLabel: string) {
    return hub.test.asOwner(
      `insert into apps.app_session (token_hash, host_label, person_id, company_id, project_id, hub_session_id)
        select $1, $2, $3, $4, $5, id from auth.session where user_id = $3 limit 1`,
      [randomBytes(32).toString('hex'), hostLabel, who.id, companyId, projectId],
    )
  }
  return { read, session }
}

/** Who the migration finds: each kind of person, with the signal of use or the row each one left. */
async function usage(t: TestContext) {
  const c = await appCompany(t)
  const { hub, ana, companyId, projectId, projects } = c
  // Pedidos declares roles, Estoque none, and Vendas was never published.
  const estoqueId = await c.projectNamed('Estoque')
  await c.release(estoqueId)
  const vendasId = await c.projectNamed('Vendas')
  async function person(name: string, role = 'member') {
    const email = `${name.toLowerCase()}@example.test`
    return memberOn(hub, companyId, { name: `${name} Teste`, email }, role)
  }
  const reads = await person('Caio')
  const open = await person('Nina')
  const preview = await person('Pia')
  const quiet = await person('Rita')
  const builderRead = await person('Gil')
  const inside = await person('Fabio', 'developer')
  const rui = await person('Rui', 'admin')
  const gone = await person('Lia')
  // Old and Eva were given the apps before: Old then joined the company, Eva stayed outside.
  const old = await personOn(hub, { name: 'Olga Teste', email: 'olga@example.test' })
  const eva = await personOn(hub, { name: 'Eva Ramos', email: 'eva@example.test' })
  await c.admit(old, 'olga@example.test', 'vendedor')
  await c.admit(old, 'olga@example.test', null, `${projects}/${estoqueId}/access`)
  await c.admit(eva, 'eva@example.test', 'vendedor')
  await hub.test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at)
      values ($1, $2, $3, 'member', now())`,
    [randomBytes(16).toString('hex'), companyId, old.id],
  )
  const shared = await call(hub, ana, 'PUT', `${projects}/${projectId}/people/${inside.id}`)
  assert.equal(shared.statusCode, 204, shared.body)
  const { read, session } = signalsIn(c)
  await read(reads, 'APP')
  await read(reads, 'APP', vendasId)
  await session(open, 'pedidos--empresa-a')
  await session(preview, 'pedidos--empresa-a--previa')
  await read(builderRead, 'BUILDER')
  for (const who of [ana, rui, inside, gone, eva]) await read(who, 'APP')
  assert.equal((await removeMemberOf(hub, ana, companyId, gone.id)).statusCode, 200)
  const people = { reads, open, preview, quiet, old, eva }
  return { c, ...people }
}

test('a migração põe na lista de cada app publicado o membro que deixou sinal de uso', async (t) => {
  const { c, reads, open, preview, quiet, old, eva } = await usage(t)
  const { hub } = c
  function rows() {
    return hub.test.asOwner(
      `select p.name, a.person_id, a.role, a.every_role from projects.app_access a
        join projects.project p on p.id = a.project_id order by p.name, a.person_id`,
    )
  }
  const evaBefore = await hub.test.asOwner(
    'select granted_at from projects.app_access where person_id = $1',
    [eva.id],
  )

  await hub.test.asOwner(await BACKFILL)

  function row(name: string, who: Person, role: string | null, everyRole: boolean) {
    return { name, person_id: who.id, role, every_role: everyRole }
  }
  const expected = [
    row('Estoque', old, null, false),
    row('Pedidos', reads, null, true),
    row('Pedidos', open, null, true),
    row('Pedidos', old, null, true),
    row('Pedidos', eva, 'vendedor', false),
  ].sort((a, b) => a.name.localeCompare(b.name) || a.person_id.localeCompare(b.person_id))
  assert.deepEqual(await rows(), expected, `${preview.id} ${quiet.id} are left out`)
  assert.deepEqual(
    await hub.test.asOwner('select granted_at from projects.app_access where person_id = $1', [
      eva.id,
    ]),
    evaBefore,
  )
  const written = await hub.test.asOwner(
    `select count(distinct granted_at)::int as instants from projects.app_access
      where person_id <> $1`,
    [eva.id],
  )
  assert.deepEqual(written, [{ instants: 1 }], 'one instant undoes the migration')
})
