import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProposedTreatment } from '@conexus/hub-api'
import { listed as copiedListed, named } from '../copies/test-lake-list.ts'
import { ANA_OWNER } from '../identity/test-hub.ts'
import { removeMemberOf } from '../identity/test-library.ts'
import { OF_NOTAS, tableOf, treatmentOn } from './test-treatment.ts'

test('created: a Prata table carries its copied table marking, an Ouro table its treatment creation', async (t) => {
  const markedAt = new Date('2026-12-01T10:00:00.000Z')
  const on = await treatmentOn(t, { now: () => markedAt })
  const silver = tableOf(await on.listed(), 'silver', 'sankhya__notas')
  const copied = named(await copiedListed(on), 'sankhya__notas')
  assert.ok(silver.layer === 'silver')
  assert.equal(silver.id, copied.id)
  assert.deepEqual(silver.created, copied.created)
  assert.deepEqual(silver.created, {
    at: markedAt.toISOString(),
    by: { name: ANA_OWNER.name },
  })

  const caio = await on.member('Caio', 'admin')
  const proposed = await on.propose(OF_NOTAS, 'venda', caio)
  assert.equal(proposed.statusCode, 201, proposed.body)
  const { version } = ProposedTreatment.parse(proposed.json())
  const gold = tableOf(await on.listed(), 'gold', 'venda')
  assert.ok(gold.layer === 'gold')
  assert.deepEqual(gold.created, { at: version.proposedAt, by: { name: 'Caio' } })

  const removed = await removeMemberOf(on.hub, on.ana, on.companyId, caio.id)
  assert.equal(removed.statusCode, 200, removed.body)
  const after = tableOf(await on.listed(), 'gold', 'venda')
  assert.ok(after.layer === 'gold')
  assert.deepEqual(after.created, { at: version.proposedAt, by: null })
})
