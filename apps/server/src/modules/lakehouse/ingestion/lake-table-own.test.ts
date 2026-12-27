import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeRun } from '@conexus/contracts'
import { LakeTableName } from '@conexus/contracts'
import { lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import { listed, named, runsOf as tableRunsOf } from './test-lake-list.ts'
import type { RunEnd } from './test-lake-rounds.ts'
import { closed, counted, opened, rounds, T1, T2 } from './test-lake-rounds.ts'

// Decision 1a of #1943: "Preços está 'Em dia' nesta rodada". A table is up to date in a round that
// stopped elsewhere only when the lake applied it there.

const STOPPED_ON_PARCEIROS = {
  kind: 'ERROR',
  code: 'COPY_COLUMN_TYPE_CHANGED',
  table: LakeTableName.parse(PARCEIROS.name),
  system: null,
  column: {
    name: 'QTDNEG',
    from: { type: 'bigint', decimal: null },
    to: { type: 'numeric', decimal: { precision: 12, scale: 2 } },
  },
} as const satisfies RunEnd

function outcomeOf(run: LakeRun | null | undefined) {
  assert.ok(run)
  return run.outcome
}

/** The outcome of Notas in the four reads that show a table's round: the list, its rounds, the connection's tables and the round's own. */
async function notasIn(on: Awaited<ReturnType<typeof lakeCopyOn>>, matriz: string) {
  const list = await listed(on)
  const own = await tableRunsOf(on, named(list, NOTAS.name))
  const view = on.viewOf(await on.get(matriz))
  const marked = view.tables.find((table) => table.source === NOTAS.source)?.copy
  assert.ok(marked?.kind === 'MARKED')
  return {
    list: outcomeOf(named(list, NOTAS.name).lastRun),
    own: outcomeOf(own[0]),
    marked: outcomeOf(marked.lastRun),
    round: outcomeOf(view.lastRun),
  }
}

test('a tabela que a rodada aplicou fica completa em toda leitura; a rodada e a tabela onde parou ficam com o erro', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  await closed(on, matriz, STOPPED_ON_PARCEIROS, [
    counted(NOTAS, 7, T1, T2, true),
    counted(PARCEIROS, 0, T2),
  ])
  assert.deepEqual(await notasIn(on, matriz), {
    list: 'COMPLETE',
    own: 'COMPLETE',
    marked: 'COMPLETE',
    round: 'ERROR',
  })
  const list = await listed(on)
  assert.equal(outcomeOf(named(list, PARCEIROS.name).lastRun), 'ERROR')
  const [round] = await rounds(on, matriz)
  assert.equal(round?.run.outcome, 'ERROR')
})

test('a tabela que a rodada leu e o lago não aplicou continua com o erro (#1981, MERGE que falhou)', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  await closed(on, matriz, STOPPED_ON_PARCEIROS, [
    counted(NOTAS, 7, T1, T2),
    counted(PARCEIROS, 0, T2),
  ])
  assert.deepEqual(await notasIn(on, matriz), {
    list: 'ERROR',
    own: 'ERROR',
    marked: 'ERROR',
    round: 'ERROR',
  })
})

test('a tabela onde a rodada parou continua com o erro mesmo que o lago tenha guardado as linhas dela', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  await closed(on, matriz, STOPPED_ON_PARCEIROS, [
    counted(NOTAS, 7, T1, T2, true),
    counted(PARCEIROS, 3, T1, T2, true),
  ])
  const list = await listed(on)
  assert.equal(outcomeOf(named(list, PARCEIROS.name).lastRun), 'ERROR')
  assert.equal(outcomeOf(named(list, NOTAS.name).lastRun), 'COMPLETE')
})
