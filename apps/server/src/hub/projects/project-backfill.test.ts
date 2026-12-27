import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { memberOn, removeMemberOf } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import { call, post } from '../../testing/test-hub.ts'
import { companyForVersions, send } from '../apps/test-versions.ts'

// Decision F3: who is in each Projeto made before part 2 of access.
const BACKFILL = readFile(
  new URL(
    '../../../migrations/20261201043151_project_member_backfill/migration.sql',
    import.meta.url,
  ),
  'utf8',
)

test('a migração dá a cada Projeto antigo as linhas que os dados de hoje sustentam', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, bruno, companyId, projects, projectId } = subject
  async function person(name: string, role: string) {
    const email = `${name.toLowerCase()}@example.test`
    const made = await memberOn(hub, companyId, { name: `${name} Teste`, email }, role)
    if (role === 'developer') {
      const shared = await call(hub, ana, 'PUT', `${projects}/${projectId}/people/${made.id}`)
      assert.equal(shared.statusCode, 204, shared.body)
    }
    return made
  }
  const dora = await person('Dora', 'developer')
  const bia = await person('Bia', 'developer')
  const lia = await person('Lia', 'developer')
  const edu = await person('Edu', 'developer')
  const fabio = await person('Fabio', 'developer')
  const gil = await person('Gil', 'developer')
  const caio = await person('Caio', 'member')
  const rui = await person('Rui', 'admin')
  function read(who: Person, agent: string, project = projectId) {
    return hub.test.asOwner(
      `insert into data.data_read (id, company_id, at, person_id, agent, project_id, verb, tables, outcome, ms)
        values (gen_random_uuid(), $1, now(), $2, $3, $4, 'SAMPLE', '{}', 'OK', 1)`,
      [companyId, who.id, agent, project],
    )
  }
  // Dora sends the oldest version left, Bia and Lia the next ones; Bruno publishes; Gil converses
  // with the Builder; Edu read data through it; Fábio only through the app, which is no building;
  // Caio, a member, and Rui, an administrator, need no row; Lia then leaves the company.
  for (const who of [dora, bia, lia]) assert.ok((await send(subject, who)).preview)
  const published = await call(hub, bruno, 'PUT', `${projects}/${projectId}/published-version`, {
    number: 2,
  })
  assert.equal(published.statusCode, 200, published.body)
  await hub.test.asOwner(
    `insert into projects.conversation (id, company_id, project_id, person_id, agent, attempt_key, created_at)
      values (gen_random_uuid(), $1, $2, $3, 'builder', gen_random_uuid()::text, now())`,
    [companyId, projectId, gil.id],
  )
  await read(edu, 'BUILDER')
  await read(rui, 'BUILDER')
  await read(fabio, 'APP')
  await read(caio, 'BUILDER')
  assert.equal((await removeMemberOf(hub, ana, companyId, lia.id)).statusCode, 200)
  // Estoque, being deleted, keeps no one.
  const estoque = await post(hub, ana, projects, { name: 'Estoque' })
  const estoqueId = String(Object(estoque.json()).project.id)
  await read(dora, 'BUILDER', estoqueId)
  await hub.test.asOwner('update projects.project set deleting_since = now() where id = $1', [
    estoqueId,
  ])

  await hub.test.asOwner('delete from projects.project_member')
  await hub.test.asOwner(await BACKFILL)
  const rows = await hub.test.asOwner(
    'select project_id, person_id, creator from projects.project_member order by person_id',
  )
  const expected = [
    { project_id: projectId, person_id: dora.id, creator: true },
    { project_id: projectId, person_id: bia.id, creator: false },
    { project_id: projectId, person_id: bruno.id, creator: false },
    { project_id: projectId, person_id: edu.id, creator: false },
    { project_id: projectId, person_id: gil.id, creator: false },
  ].sort((one, other) => one.person_id.localeCompare(other.person_id))
  assert.deepEqual(rows, expected)
  const granted = await hub.test.asOwner(
    'select count(distinct granted_at)::int as instants from projects.project_member',
  )
  assert.deepEqual(granted, [{ instants: 1 }], 'one instant undoes the migration')
})
