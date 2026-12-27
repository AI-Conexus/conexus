import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeRun } from '@conexus/contracts'
import { LakeTableName } from '@conexus/contracts'
import { lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, runsOf as tableRunsOf } from './test-lake-list.ts'
import {
  again,
  closed,
  counted,
  given,
  inEveryRead,
  opened,
  openRun,
  rounds,
  T1,
  T2,
} from './test-lake-rounds.ts'

const QTDNEG = {
  name: 'QTDNEG',
  from: { type: 'bigint', decimal: null },
  to: { type: 'numeric', decimal: { precision: 12, scale: 2 } },
} as const

function changedOf(run: LakeRun | null | undefined) {
  assert.ok(run?.outcome === 'ERROR')
  return run.changedColumn
}

test('a coluna que mudou de tipo fica na rodada e chega às quatro leituras só para quem lê a tabela onde parou', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const changed = {
    kind: 'ERROR',
    code: 'COPY_COLUMN_TYPE_CHANGED',
    table: LakeTableName.parse(PARCEIROS.name),
    system: null,
    column: QTDNEG,
  } as const
  await closed(on, matriz, changed, [counted(NOTAS, 7, T1, T2), counted(PARCEIROS, 0, T2)])
  const [stored] = await on.rows(
    `select changed_column, changed_from, changed_to from copies.lake_run where connection_id = $1`,
    [matriz],
  )
  assert.deepEqual(stored, {
    changed_column: 'QTDNEG',
    changed_from: QTDNEG.from,
    changed_to: QTDNEG.to,
  })

  const tables = await listed(on)
  const notas = named(tables, NOTAS.name)
  const bia = await given(on, 'Bia', 'member', { kind: 'TABLES', tables: [notas.id] })
  async function reads(who: On['ana']) {
    const list = await listed(on, who)
    const own = await tableRunsOf(on, notas, who)
    const [round] = await rounds(on, matriz, who)
    const view = on.viewOf(await on.get(matriz, who))
    const marked = view.tables.find((table) => table.source === NOTAS.source)?.copy
    assert.ok(marked?.kind === 'MARKED')
    const runs = [named(list, NOTAS.name).lastRun, own[0], round?.run, view.lastRun, marked.lastRun]
    return runs.map(changedOf)
  }
  assert.deepEqual(await reads(on.ana), inEveryRead(QTDNEG))
  assert.deepEqual(await reads(bia), inEveryRead(null), 'Bia does not read Parceiros')

  await again(on, matriz)
  const unreachable = {
    kind: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    table: null,
    system: null,
  } as const
  await closed(on, matriz, unreachable, [])
  const [newest] = await rounds(on, matriz)
  assert.equal(changedOf(newest?.run), null, 'another failure carries no column')
})

test('a rodada com o código novo e sem a coluna é recusada pelo banco', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const run = await openRun(on, matriz)
  const end = {
    kind: 'ERROR',
    code: 'COPY_COLUMN_TYPE_CHANGED',
    table: null,
    system: null,
  } as const
  await assert.rejects(
    on.hub.lakeRuns.closeLakeRun(on.at, { run, end, tables: [], cause: 'RESULT', machine: null }),
    (error: unknown) => {
      const refused = error instanceof Error && error.cause instanceof Error ? error.cause : error
      assert.ok(refused instanceof Error)
      assert.deepEqual(
        { code: Reflect.get(refused, 'code'), constraint: Reflect.get(refused, 'constraint') },
        { code: '23514', constraint: 'lake_run_changed' },
      )
      return true
    },
  )
})
