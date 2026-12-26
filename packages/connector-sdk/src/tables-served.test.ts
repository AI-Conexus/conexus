import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Answered, ProbeVerdict, SourceProbe } from '@conexus/connector-sdk'
import {
  defineConnector,
  defineOperation,
  defineTables,
  get,
  sourceServed,
} from '@conexus/connector-sdk'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'

const tables = armazem.tables ?? assert.fail()
const REASON = { 'pt-BR': 'Banco antigo.', en: 'Old database.' }
const NATIVE = { status: 200, code: null, message: null, body: null }

const REFUSED: Answered<string> = { kind: 'REFUSED', native: NATIVE }
const UNREADABLE: Answered<string> = { kind: 'UNREADABLE', native: NATIVE }
const SYSTEM_DOWN: Answered<string> = { kind: 'UNREADABLE', native: { ...NATIVE, status: 503 } }
const BUSY: Answered<string> = { kind: 'BUSY', native: NATIVE, waitMs: null }
const NEEDS_REAUTH: Answered<string> = { kind: 'AUTH_REFUSED', native: NATIVE }

function said(value: string): Answered<string> {
  return { kind: 'OK', value }
}

/** `SERVED`, `OLD` and `UNDECLARED` prove what they say; any other answer proves nothing. */
function proven(value: string): ProbeVerdict | null {
  if (value === 'SERVED') return { kind: 'SERVED' }
  return value === 'OLD' || value === 'UNDECLARED' ? { kind: 'NOT_SERVED', reason: value } : null
}

/** What the source answers when the probes are asked, and which of them were. */
async function asked(...answers: Answered<string>[]) {
  const asks: number[] = []
  const probes = answers.map(
    (answer, at): SourceProbe<string> => ({
      operation: defineOperation({
        id: `sonda${at}`,
        class: 'read',
        subject: 'cadastros',
        idempotent: true,
        summary: { 'pt-BR': 'Pergunta o banco.', en: 'Asks the database.' },
        label: { 'pt-BR': 'Banco', en: 'Database' },
        input: z.object({}),
        output: z.string(),
        probe: () => ({}),
        request: () => get('/lojas'),
        answer: () => {
          asks.push(at)
          return answer
        },
      }),
      proves: proven,
    }),
  )
  const connector = defineConnector({
    ...armazem,
    tables: defineTables({ ...tables, served: { probes, reasons: { OLD: REASON } } }),
  })
  const served = await sourceServed(await tableReachOf(connector, armazemFake()))
  return { served, asks }
}

test('a primeira sonda que prova decide, e nenhuma outra é perguntada', async () => {
  assert.deepEqual(await asked(said('SERVED'), said('OLD')), {
    served: { kind: 'SERVED' },
    asks: [0],
  })
  assert.deepEqual(await asked(said('OLD'), said('SERVED')), {
    served: { kind: 'NOT_SERVED', reason: 'OLD', text: REASON },
    asks: [0],
  })
})

test('a sonda recusada, a que não se lê e a que não prova nada passam à próxima', async () => {
  for (const nothing of [REFUSED, UNREADABLE, said('outra coisa')]) {
    assert.deepEqual(await asked(nothing, said('OLD')), {
      served: { kind: 'NOT_SERVED', reason: 'OLD', text: REASON },
      asks: [0, 1],
    })
  }
})

test('fonte fora de alcance encerra as sondas sem concluir, e o login recusado diz que foi ele', async () => {
  for (const stop of [SYSTEM_DOWN, BUSY]) {
    assert.deepEqual(await asked(stop, said('SERVED')), { served: { kind: 'UNKNOWN' }, asks: [0] })
  }
  const refused = await asked(NEEDS_REAUTH, said('SERVED'))
  assert.deepEqual(refused.asks, [0])
  assert.partialDeepStrictEqual(refused.served, {
    kind: 'LOGIN_REFUSED',
    failed: { code: 'COPY_SOURCE_NEEDS_REAUTH' },
  })
})

test('sem nenhuma prova no fim, não se sabe', async () => {
  assert.deepEqual(await asked(REFUSED, said('outra coisa')), {
    served: { kind: 'UNKNOWN' },
    asks: [0, 1],
  })
})

test('o conector sem sondas é servido, sem perguntar nada', async () => {
  assert.equal(armazem.tables?.served, undefined)
  assert.deepEqual(await sourceServed(await tableReachOf(armazem, armazemFake())), {
    kind: 'SERVED',
  })
})

test('um motivo que a sonda prova e o conector não declarou é erro de programa', async () => {
  await assert.rejects(asked(said('UNDECLARED')), /UNDECLARED/)
})

test('defineTables recusa um motivo sem texto num dos dois idiomas', () => {
  for (const [text, field] of [
    [{ 'pt-BR': 'Banco antigo.', en: ' ' }, /served\.reasons\.OLD\.en/],
    [{ 'pt-BR': '', en: 'Old database.' }, /served\.reasons\.OLD\.pt-BR/],
  ] as const)
    assert.throws(
      () => defineTables({ ...tables, served: { probes: [], reasons: { OLD: text } } }),
      field,
    )
})
