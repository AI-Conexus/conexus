import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProviderAnswer } from '@conexus/connector-sdk'
import { defineConnector, defineOperation } from '@conexus/connector-sdk'
import {
  assertFixedExist,
  assertRefusalsRead,
  assertWriteNeedsProofToRefuse,
} from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { armazem, lancarPedido } from './test-connector.ts'

/** The invented connector with its one write replaced by a changed copy. */
function withWrite(changes: Record<string, unknown>) {
  return defineConnector({ ...armazem, writes: [{ ...lancarPedido, ...changes }] })
}

test('as recusas gravadas: o conector as lê com o tipo gravado e todo texto do corpo na mensagem', () => {
  assertRefusalsRead(armazem)
  // A reader that drops the cause the provider keeps in `details`.
  const withoutCause = withWrite({
    answer: (answer: ProviderAnswer) => {
      const read = lancarPedido.answer(answer)
      return read.kind === 'REFUSED'
        ? { ...read, native: { ...read.native, message: 'Pedido recusado.' } }
        : read
    },
  })
  assert.throws(() => assertRefusalsRead(withoutCause), /O produto \[999\] não existe/)
  const wrongKind = withWrite({
    answer: (answer: ProviderAnswer) => {
      const read = lancarPedido.answer(answer)
      return read.kind === 'REFUSED' ? { ...read, kind: 'UNREADABLE' } : read
    },
  })
  assert.throws(() => assertRefusalsRead(wrongKind), /reads its recorded refusal/)
})

test('uma escrita só recusa com prova: um 200 sem o id e sem recusa do sistema é ilegível', () => {
  assertWriteNeedsProofToRefuse(armazem)
  // A reader that takes a 2xx without the id for the vendor's refusal, so the person is told it did not happen.
  const refusesWithoutProof = withWrite({
    answer: (answer: ProviderAnswer) => {
      const read = lancarPedido.answer(answer)
      return read.kind === 'UNREADABLE' ? { ...read, kind: 'REFUSED' } : read
    },
  })
  assert.throws(
    () => assertWriteNeedsProofToRefuse(refusesWithoutProof),
    /is unreadable, not refused/,
  )
})

const base = {
  id: 'ping',
  subject: 'ping',
  idempotent: true,
  summary: { 'pt-BR': 'Ping.', en: 'Ping.' },
  label: { 'pt-BR': 'Ping', en: 'Ping' },
  input: z.object({}),
  output: z.object({}),
  probe: () => ({}),
  request: () => ({ method: 'GET' as const, path: '/ping' as const, query: {}, body: undefined }),
  answer: () => ({
    kind: 'UNREADABLE' as const,
    native: { status: 0, code: null, message: null, body: null },
  }),
}

test('uma escrita declara o incerto e o id; sem eles não compila', () => {
  // @ts-expect-error a write without uncertain and idOf does not compile
  defineOperation({ ...base, class: 'write' })
  // @ts-expect-error a write that lacks idOf does not compile
  defineOperation({
    ...base,
    class: 'write',
    uncertain: () => false,
  })
  assert.equal(defineOperation({ ...base, class: 'read' }).class, 'read')
})

test('os campos fixos existem no input da operação', () => {
  assertFixedExist(armazem)
  assert.throws(
    () => assertFixedExist(withWrite({ fixed: ['notaModel'] })),
    /"notaModel" is a field of its input/,
  )
})
