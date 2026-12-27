import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProposedTreatment } from '@conexus/contracts'
import { memberOn, removeMemberOf } from '../../../platform/identity/test-library.ts'
import { ANA_OWNER, CARLA, call } from '../../../testing/test-hub.ts'
import { listed as copiedListed, named } from '../ingestion/test-lake-list.ts'
import { OF_NOTAS, tableOf, treatmentOn } from './test-treatment.ts'

test('created: a Prata table carries its copied table marking, an Ouro table its treatment creation', async (t) => {
  const markedAt = new Date('2026-12-01T10:00:00.000Z')
  const on = await treatmentOn(t, { now: () => markedAt })
  const silver = tableOf(await on.listed(), 'silver', 'sankhya__notas')
  const copied = named(await copiedListed(on), 'sankhya__notas')
  assert.ok(silver.layer === 'silver')
  assert.equal(silver.id, copied.id)
  assert.deepEqual(silver.created, copied.created)
  assert.deepEqual(silver.created, { at: markedAt.toISOString(), by: { name: ANA_OWNER.name } })

  const caio = await on.member('Caio', 'admin')
  const proposed = await on.propose(OF_NOTAS, 'venda', caio)
  assert.equal(proposed.statusCode, 201, proposed.body)
  const { version } = ProposedTreatment.parse(proposed.json())
  const gold = tableOf(await on.listed(), 'gold', 'venda')
  assert.ok(gold.layer === 'gold')
  assert.deepEqual(gold.created, { at: version.proposedAt, by: { name: 'Caio' } })
})

test('created: a later version by someone else leaves the Ouro creation with the first proposer', async (t) => {
  const on = await treatmentOn(t)
  const caio = await on.member('Caio', 'admin')
  const first = await on.propose(OF_NOTAS, 'venda', caio)
  assert.equal(first.statusCode, 201, first.body)
  const { id, version } = ProposedTreatment.parse(first.json())
  const dora = await on.member('Dora', 'admin')
  const second = await on.change(id, 'select nunota from silver.sankhya__notas', dora)
  assert.equal(second.statusCode, 201, second.body)

  const gold = tableOf(await on.listed(), 'gold', 'venda')
  assert.ok(gold.layer === 'gold')
  assert.equal(gold.proposal?.number, 2)
  assert.equal(gold.proposal?.proposedBy, 'Dora')
  assert.deepEqual(gold.created, { at: version.proposedAt, by: { name: 'Caio' } })
})

test('created: a creator who left the company is still named, on Prata and on Ouro', async (t) => {
  const on = await treatmentOn(t)
  const caio = await on.member('Caio', 'admin')
  await on.rows(`update copies.lake_table set created_by = $1 where name = 'sankhya__notas'`, [
    caio.id,
  ])
  const proposed = await on.propose(OF_NOTAS, 'frete', caio)
  assert.equal(proposed.statusCode, 201, proposed.body)
  const { version } = ProposedTreatment.parse(proposed.json())
  const before = await on.listed()

  const removed = await removeMemberOf(on.hub, on.ana, on.companyId, caio.id)
  assert.equal(removed.statusCode, 200, removed.body)
  const after = await on.listed()

  const silver = tableOf(after, 'silver', 'sankhya__notas')
  const gold = tableOf(after, 'gold', 'frete')
  assert.ok(silver.layer === 'silver' && gold.layer === 'gold')
  assert.equal(silver.created?.by?.name, 'Caio')
  assert.deepEqual(gold.created, { at: version.proposedAt, by: { name: 'Caio' } })
  assert.deepEqual(after, before)
})

test('created: someone who may not read the treated tables gets 404 and learns no name', async (t) => {
  const on = await treatmentOn(t)
  const caio = await on.member('Caio', 'admin')
  assert.equal((await on.propose(OF_NOTAS, 'venda', caio)).statusCode, 201)
  const carla = await memberOn(on.hub, on.companyId, CARLA, 'developer')
  const refused = await call(on.hub, carla, 'GET', on.base)
  assert.equal(refused.statusCode, 404, refused.body)
  assert.ok(!refused.body.includes('Caio'))
  assert.ok(!refused.body.includes(ANA_OWNER.name))
})
