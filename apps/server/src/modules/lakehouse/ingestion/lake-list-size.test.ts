import assert from 'node:assert/strict'
import { test } from 'node:test'
import { removeMemberOf } from '../../../platform/identity/test-library.ts'
import { ANA_OWNER } from '../../../testing/test-hub.ts'
import { DAILY, EXCLUIDAS, finished, lakeCopyOn, NOTAS } from './test-lake-copy.ts'
import { listed, named } from './test-lake-list.ts'

async function markedNotas(on: Awaited<ReturnType<typeof lakeCopyOn>>) {
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  return connection
}

test('size: a round closed with the size serves it; before any round, null', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await markedNotas(on)
  assert.equal(named(await listed(on), 'sankhya__notas').bytes, null)
  await finished(on, connection, ['sankhya__notas'], undefined, 6_100_000)
  assert.equal(named(await listed(on), 'sankhya__notas').bytes, 6_100_000)
})

test('size kept: a round without the size leaves it, a round that could not read it stores null, and a negative size is refused', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await markedNotas(on)
  await finished(on, connection, ['sankhya__notas'], undefined, 6_100_000)

  assert.equal((await on.run(connection)).statusCode, 202)
  await finished(on, connection, ['sankhya__notas'])
  assert.equal(named(await listed(on), 'sankhya__notas').bytes, 6_100_000, 'absent: untouched')

  assert.equal((await on.run(connection)).statusCode, 202)
  await finished(on, connection, ['sankhya__notas'], undefined, null)
  assert.equal(
    named(await listed(on), 'sankhya__notas').bytes,
    null,
    'null: unknown, not the old size',
  )

  await assert.rejects(on.rows(`update copies.lake_table set bytes = -1`), /lake_table_bytes/)
})

test('created by who marked: the Hub clock and the person, new at every marking', async (t) => {
  let now = new Date('2026-12-01T10:00:00.000Z')
  const on = await lakeCopyOn(t, { now: () => now })
  const connection = await markedNotas(on)
  const first = named(await listed(on), 'sankhya__notas').created
  assert.deepEqual(first, { at: '2026-12-01T10:00:00.000Z', by: { name: ANA_OWNER.name } })

  await finished(on, connection, ['sankhya__notas'])
  assert.equal((await on.put(connection, { tables: [], ...DAILY })).statusCode, 200)
  now = new Date('2026-12-02T11:30:00.000Z')
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  assert.deepEqual(named(await listed(on), 'sankhya__notas').created, {
    at: '2026-12-02T11:30:00.000Z',
    by: { name: ANA_OWNER.name },
  })
})

test('created unknown: a removal list the Hub adds has no person, a table from before the migration has no creation or size', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, EXCLUIDAS], ...DAILY })).statusCode, 200)
  await on.rows(`delete from copies.lake_table where name = 'sankhya__notas_excluidas'`)
  await on.hub.lakeClock.start()
  await on.hub.lakeClock.stop()
  const list = named(await listed(on), 'sankhya__notas_excluidas').created
  assert.equal(list?.by, null)
  assert.ok(list !== null && !Number.isNaN(Date.parse(list.at)), 'the list has its date')

  await on.rows(
    `update copies.lake_table set created_at = null, created_by = null, bytes = null where name = 'sankhya__notas'`,
  )
  const old = named(await listed(on), 'sankhya__notas')
  assert.deepEqual([old.created, old.bytes], [null, null])
})

test('creator left: the table keeps its date and the name', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const caio = await on.member('Caio', 'admin')
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY }, caio)).statusCode, 200)
  const before = named(await listed(on), 'sankhya__notas').created
  assert.equal(before?.by?.name, 'Caio')

  const removed = await removeMemberOf(on.hub, on.ana, on.companyId, caio.id)
  assert.equal(removed.statusCode, 200, removed.body)
  const after = named(await listed(on), 'sankhya__notas').created
  assert.deepEqual(after, { at: before?.at, by: { name: 'Caio' } })
})
