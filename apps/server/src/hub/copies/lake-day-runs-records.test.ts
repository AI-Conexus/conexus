import assert from 'node:assert/strict'
import { test } from 'node:test'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { lakeCopyOn, NOTAS } from './test-lake-copy.ts'
import { dayOf, ranAt, treated } from './test-lake-day.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, read } from './test-lake-list.ts'
import { opened } from './test-lake-rounds.ts'

/** The body of one connection's copies, as `who` reads them. */
async function runsOfConnection(on: On, connectionId: string, who: On['ana']) {
  const url = `/api/companies/${on.companyId}/connections/${connectionId}/lake-copy/runs`
  const answered = await read(on, url, who)
  assert.equal(answered.statusCode, 200, answered.body)
  return answered.body
}

test('quem rodou e quem parou é só de dono e administrador: quem lê a tabela vê a rodada sem os nomes', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const stopped = await ranAt(on, matriz, { kind: 'INTERRUPTED' }, '2026-12-10T12:00:00.000Z')
  await on.rows('update copies.lake_run set stopped_by = $2, requested_by = $2 where id = $1', [
    stopped,
    on.ana.id,
  ])
  const built = [{ name: 'silver__sankhya__notas', status: 'BUILT' }]
  const ended = { at: '2026-12-10T13:00:00.000Z', stoppedBy: on.ana.id, models: built }
  await treated(on, { state: 'STOPPED', ...ended })
  await on.rows('update treatment.run set requested_by = $1', [on.ana.id])
  const notas = named(await listed(on), NOTAS.name)
  const bia = await on.member('Bia', 'member')
  const dora = await on.member('Dora', 'admin')
  // The member reads the copy's table and the one the treatment built, so both runs reach them.
  const onlyNotas = {
    ...NO_LAKE,
    bronze: { kind: 'TABLES', tables: [notas.id] },
    silver: { kind: 'LAYER' },
  }
  const given = await grantsOf(on.hub, on.companyId).lake(
    on.ana,
    { kind: 'PERSON', personId: bia.id },
    onlyNotas,
  )
  assert.equal(given.statusCode, 204, given.body)

  const mine = await dayOf(on, bia)
  const [theTreatment, copy] = mine.runs
  assert.ok(theTreatment?.kind === 'treatment' && theTreatment.run.state === 'STOPPED')
  assert.deepEqual([theTreatment.requestedBy, theTreatment.run.stoppedBy], [null, null])
  assert.ok(copy?.kind === 'copy' && copy.run.outcome === 'INTERRUPTED')
  assert.deepEqual([copy.requestedBy, copy.run.stoppedBy], [null, null])
  assert.equal(mine.body.includes('Ana Lima'), false, mine.body)
  const theirs = await runsOfConnection(on, matriz, bia)
  assert.equal(theirs.includes('Ana Lima'), false, theirs)

  for (const who of [on.ana, dora]) {
    const [treatment, seen] = (await dayOf(on, who)).runs
    assert.ok(treatment?.kind === 'treatment' && treatment.run.state === 'STOPPED')
    assert.deepEqual(treatment.run.stoppedBy, { name: 'Ana Lima' })
    assert.equal(treatment.requestedBy?.name, 'Ana Lima')
    assert.ok(seen?.kind === 'copy' && seen.run.outcome === 'INTERRUPTED')
    assert.deepEqual(seen.run.stoppedBy, { name: 'Ana Lima' })
    assert.equal(seen.requestedBy?.name, 'Ana Lima')
    assert.match(await runsOfConnection(on, matriz, who), /Ana Lima/)
  }
})
