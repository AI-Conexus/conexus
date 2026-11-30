import assert from 'node:assert/strict'
import { test } from 'node:test'
import { operationLabel } from './public.ts'

test('uma escrita tem o rótulo do kit, e uma operação que o kit não tem se chama pelo próprio id', () => {
  assert.equal(operationLabel('sankhya', 'lancarPedido'), 'Lançar pedido')
  assert.equal(operationLabel('sankhya', 'inventada'), 'inventada')
})
