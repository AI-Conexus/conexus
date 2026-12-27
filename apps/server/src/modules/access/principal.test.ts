import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { ConnectionId } from '@conexus/contracts'
import { rolesWorld } from '../../hub/data/test-company.ts'
import { operationLeaf, Principal, principalFor } from './index.ts'

test('um Principal só sai de principalFor', async (t) => {
  const w = await rolesWorld(t)
  const made = principalFor({
    ...{ consumer: 'assistant', companyId: w.on.companyId, personId: w.brunoId },
    ...{ place: { kind: 'COMPANY' }, choice: { kind: 'ANY' } },
  })
  const fields = {
    ...{ consumer: made.consumer, companyId: made.companyId, personId: made.personId },
    ...{ place: made.place, declared: made.declared },
  }
  // @ts-expect-error: an object of the Principal's shape is not a Principal
  const literal: Principal = fields
  // @ts-expect-error: the Principal's constructor is private
  const built = new Principal(fields)
  assert.ok(made instanceof Principal)
  assert.ok(!(literal instanceof Principal))
  assert.deepEqual([made.place, made.declared], [{ kind: 'COMPANY' }, undefined])
  assert.ok(built instanceof Principal, 'only the compiler refuses the constructor')
})

test('may diz o teto e o fora do alcance', async (t) => {
  const w = await rolesWorld(t)
  const sankhya = w.on.connectionId
  const view = await w.on.hub.access.viewOf(
    principalFor({
      ...{ consumer: 'assistant', companyId: w.on.companyId, personId: w.brunoId },
      ...{ place: { kind: 'COMPANY' }, choice: { kind: 'ANY' } },
    }),
  )
  assert.deepEqual(view.may(operationLeaf(sankhya, 'pedidos'), 'WRITE'), {
    kind: 'REFUSED',
    reason: 'ABOVE_CEILING',
  })
  const elsewhere = ConnectionId.parse(randomUUID())
  assert.deepEqual(view.may(operationLeaf(elsewhere, 'clientes'), 'READ'), {
    kind: 'REFUSED',
    reason: 'OUT_OF_REACH',
  })
  assert.deepEqual(view.may(operationLeaf(sankhya, 'pedidos'), 'READ'), {
    kind: 'ALLOWED',
    ceiling: 'READ',
  })
})
