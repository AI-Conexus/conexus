// A table over a LINK read: every page by the link the provider gave, as it gave it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProviderAnswer, TableDeclaration } from '@conexus/connector-sdk'
import { defineConnector, defineTables, readTablePage } from '@conexus/connector-sdk'
import {
  answerInOrder,
  assertListsWalk,
  tableReachOf,
  walkTable,
} from '@conexus/connector-sdk/testing'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'
import { lancamentos } from './test-connector-link.ts'

function entries(operation: 'lancamentos' | 'historico'): TableDeclaration {
  const [table] = defineTables({
    declared: [
      {
        name: operation,
        label: { 'pt-BR': 'Lançamentos', en: 'Entries' },
        description: { 'pt-BR': 'Os lançamentos.', en: 'The entries.' },
        group: 'vendas',
        source: { kind: 'OPERATION', operation, input: {} },
        key: ['id'],
        mode: { kind: 'FULL' },
        deletes: { kind: 'WHOLE_READ' },
        history: false,
        columns: {
          kind: 'DECLARED',
          columns: [{ name: 'id', type: 'bigint', description: null, path: 'id' }],
        },
      },
    ],
  }).declared
  return table ?? assert.fail()
}

function ids(rows: readonly Readonly<Record<string, string | null>>[]) {
  return rows.map((row) => Number(row.id))
}

for (const operation of ['lancamentos', 'historico'] as const) {
  test(`${operation}: every page is read by the link the last one gave, each row once`, async () => {
    const fake = armazemFake()
    const rows = await walkTable(await tableReachOf(armazem, fake), entries(operation))
    assert.deepEqual(
      ids(rows),
      Array.from({ length: 25 }, (_, at) => at + 1),
    )
    assert.deepEqual(fake.pages(), [
      `/${operation}?limit=10`,
      `/${operation}?limit=10&marca=pos%2010%2Bx`,
      `/${operation}?limit=10&marca=pos%2020%2Bx`,
    ])
  })

  test(`${operation}: an empty page with a link goes on`, async () => {
    const fake = armazemFake()
    fake.switches.secondIsEmpty = true
    const rows = await walkTable(await tableReachOf(armazem, fake), entries(operation))
    assert.deepEqual(ids(rows), [
      ...Array.from({ length: 10 }, (_, at) => at + 1),
      21,
      22,
      23,
      24,
      25,
    ])
  })

  test(`${operation}: a link to another origin is refused before anything is sent to it`, async () => {
    const fake = armazemFake()
    fake.switches.linkOrigin = 'https://evil.test'
    const reach = await tableReachOf(armazem, fake)
    const table = entries(operation)
    const first = await readTablePage({
      ...reach,
      table,
      columns: [{ name: 'id', type: 'bigint', description: null }],
      filter: { kind: 'ALL' },
      after: null,
    })
    assert.equal(first.kind, 'PAGE')
    const next = first.kind === 'PAGE' ? first.next : null
    assert.equal(next?.kind, 'LINK')
    const second = await readTablePage({
      ...reach,
      table,
      columns: [{ name: 'id', type: 'bigint', description: null }],
      filter: { kind: 'ALL' },
      after: next,
    })
    assert.partialDeepStrictEqual(second, {
      kind: 'FAILED',
      code: 'COPY_SOURCE_UNREADABLE',
      system: { code: 'PAGE_LINK_REFUSED' },
    })
    assert.equal(fake.pages().length, 1)
  })

  test(`${operation}: a second page the provider refuses fails the read`, async () => {
    const fake = armazemFake()
    fake.switches.refuseSecondPage = true
    await assert.rejects(
      walkTable(await tableReachOf(armazem, fake), entries(operation)),
      /COPY_SOURCE_REFUSED/,
    )
  })
}

test('link sem campo: the conformance walk refuses a LINK read that says more follow and names no next page', async () => {
  const dropped = {
    ...lancamentos,
    answer(answer: ProviderAnswer) {
      const read = lancamentos.answer(answer)
      return read.kind === 'OK' ? { ...read, value: { ...read.value, seguinte: undefined } } : read
    },
  }
  const connector = defineConnector({
    ...armazem,
    operations: armazem.operations.map((each) => (each.id === lancamentos.id ? dropped : each)),
  })
  await assert.rejects(assertListsWalk(connector, armazemFake()), /COPY_SOURCE_UNREADABLE/)
})

/** The invented connector with one read's answer changed: `place` laid over the value it read. */
function withPlace(operation: string, place: Record<string, unknown>) {
  const read = armazem.operations.find((each) => each.id === operation) ?? assert.fail()
  return defineConnector({
    ...armazem,
    operations: armazem.operations.map((each) =>
      each.id === operation
        ? {
            ...read,
            answer(answer: ProviderAnswer) {
              const done = read.answer(answer)
              return done.kind === 'OK'
                ? { ...done, value: Object.assign({}, done.value, place) }
                : done
            },
          }
        : each,
    ),
  })
}

for (const operation of ['lancamentos', 'historico'] as const) {
  test(`the conformance answers walk keeps the next page of the ${operation} read: a wrong link or a dropped one fails, the right one passes`, async () => {
    await answerInOrder(armazem, armazemFake())
    await assert.rejects(
      answerInOrder(
        withPlace(operation, { seguinte: 'https://armazem.test/outra?marca=1' }),
        armazemFake(),
      ),
    )
    await assert.rejects(
      answerInOrder(withPlace(operation, { seguinte: undefined }), armazemFake()),
    )
    await assert.rejects(answerInOrder(withPlace(operation, { temMais: false }), armazemFake()))
  })
}
