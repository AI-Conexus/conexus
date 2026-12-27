import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hubPorts } from '../../infra/http/test-port.ts'
import { serveEnvironment, urlFile, withRoleLock } from '../../testing/test-database.ts'
import { ANA_OWNER, BRUNO, CARLA, personOn } from '../../testing/test-hub.ts'
import { startHub } from '../../testing/test-hub-process.ts'
import { companyOn } from '../identity/test-library.ts'
import { recorded } from './test-admin-entries.ts'

const MIGRATION = `name like '%_admin_entry_names'`

async function previousSchema(t: Parameters<typeof companyOn>[0]) {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await personOn(hub, BRUNO)
  const operator = await personOn(hub, CARLA)
  // Undo only this migration on the disposable clone, then use the deploy command to apply it.
  await hub.test.asOwner(`alter table audit.admin_entry
    drop column if exists actor_name, drop column if exists subject_name;
    delete from drizzle.__drizzle_migrations where ${MIGRATION}`)
  function plant(actor: string, actorKind: string, subject: string | null) {
    return hub.test.asOwner(
      `insert into audit.admin_entry (id, company_id, actor_id, actor_kind, kind, subject_person_id, detail)
        values (gen_random_uuid(), $1, $2, $3, 'MEMBER_REMOVED', $4, '{}')`,
      [companyId, actor, actorKind, subject],
    )
  }
  const env = {
    ...serveEnvironment(t, hub.test.runtimeUrl, await hubPorts()),
    HUB_MIGRATION_DATABASE_URL_FILE: urlFile(t, hub.test.ownerUrl),
  }
  function migrate() {
    return withRoleLock(async () => {
      const run = startHub(t, env, ['migrate'])
      return { exit: await run.exited, lines: run.lines }
    })
  }
  return { hub, ana, bruno, operator, companyId, plant, migrate }
}

test('deploy migration backfills the names on old audit entries', async (t) => {
  const { hub, ana, bruno, operator, companyId, plant, migrate } = await previousSchema(t)
  await plant(ana.id, 'MEMBER', bruno.id)
  await plant(operator.id, 'OPERATOR', null)
  const result = await migrate()
  assert.equal(result.exit, 0, JSON.stringify(result.lines))
  assert.deepEqual(
    await hub.test.asOwner(
      'select actor_kind, actor_name, subject_name from audit.admin_entry order by actor_kind',
    ),
    [
      { actor_kind: 'MEMBER', actor_name: ANA_OWNER.name, subject_name: BRUNO.name },
      { actor_kind: 'OPERATOR', actor_name: 'Conexus', subject_name: null },
    ],
  )
  const line = (await recorded(hub, ana, companyId)).find((row) => row.subject !== null)
  assert.deepEqual(line, {
    actor: { personId: ana.id, kind: 'MEMBER', name: ANA_OWNER.name },
    subject: { personId: bruno.id, name: BRUNO.name },
    entry: { kind: 'MEMBER_REMOVED', subjectPersonId: bruno.id },
  })
})

test('deploy migration aborts when a recorded person has no account', async (t) => {
  const { hub, ana, plant, migrate } = await previousSchema(t)
  const missing = crypto.randomUUID()
  for (const [actor, kind, subject, code] of [
    [missing, 'MEMBER', null, '23502'],
    [missing, 'OPERATOR', null, '23502'],
    [ana.id, 'MEMBER', missing, '23514'],
  ] as const) {
    await plant(actor, kind, subject)
    const result = await migrate()
    assert.equal(result.exit, 1, JSON.stringify(result.lines))
    assert.equal(
      result.lines.some((line) => line.code === code),
      true,
      JSON.stringify(result.lines),
    )
    assert.deepEqual(
      await hub.test.asOwner(`select name from drizzle.__drizzle_migrations where ${MIGRATION}`),
      [],
    )
    await hub.test.asOwner('delete from audit.admin_entry')
  }
})
