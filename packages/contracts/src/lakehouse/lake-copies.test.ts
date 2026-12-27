import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FAILURES } from '../core/failures.ts'
import { failuresOf } from '../core/operation.ts'
import {
  getLakeTablesOfConnection,
  LAKE_RUN_FAILURE_CODES,
  LakeCopyState,
  LakeRun,
  listLakeTableRuns,
  listLakeTables,
  RunLakeCopy,
  runLakeCopy,
  setLakeCopy,
} from './lake-copies.ts'

const RUN = {
  id: '00000000-0000-4000-8000-0000000000a1',
  startedAt: '2026-11-24T10:00:00.000Z',
  whole: false,
  attempt: 1,
}
const ENDED = { endedAt: '2026-11-24T10:01:00.000Z', read: 3, written: 3, machine: null }

test('a rodada é uma união por resultado: só a que terminou tem contagens, e só o erro tem código', () => {
  const open = { ...RUN, outcome: 'RUNNING', stopping: false }
  assert.ok(LakeRun.safeParse({ ...open, progress: null }).success)
  assert.ok(LakeRun.safeParse({ ...open, progress: { state: 'COPYING', read: 30_000 } }).success)
  assert.equal(LakeRun.safeParse(open).success, false)
  assert.ok(LakeRun.safeParse({ ...RUN, ...ENDED, outcome: 'COMPLETE' }).success)
  const interrupted = { ...RUN, ...ENDED, outcome: 'INTERRUPTED' }
  assert.ok(LakeRun.safeParse({ ...interrupted, stoppedBy: null }).success)
  assert.ok(LakeRun.safeParse({ ...interrupted, stoppedBy: { name: 'Ana' } }).success)
  assert.equal(LakeRun.safeParse({ ...RUN, outcome: 'COMPLETE' }).success, false)
  const error = {
    ...RUN,
    ...ENDED,
    outcome: 'ERROR',
    failedTable: null,
    hiddenTable: false,
    changedColumn: null,
    system: null,
    retryAt: null,
  }
  assert.equal(LakeRun.safeParse(error).success, false)
  for (const code of LAKE_RUN_FAILURE_CODES) {
    assert.ok(LakeRun.safeParse({ ...error, code }).success, code)
  }
})

test('a rodada fechada leva a máquina medida ou null; a parada do ECS diz a frase sem status', () => {
  const machine = {
    allocated: { vcpu: 1, memoryMib: 2048 },
    peak: { vcpu: 0.97, memoryMib: 771 },
    everySeconds: 5,
    samples: [[0.97, 771]],
  }
  assert.ok(LakeRun.safeParse({ ...RUN, ...ENDED, machine, outcome: 'COMPLETE' }).success)
  assert.equal(
    LakeRun.safeParse({ ...RUN, ...ENDED, machine: undefined, outcome: 'COMPLETE' }).success,
    false,
  )
  const lost = { ...RUN, ...ENDED, outcome: 'ERROR', code: 'COPY_TASK_LOST', failedTable: null }
  const system = { status: null, code: null, message: 'Essential container in task exited' }
  assert.ok(
    LakeRun.safeParse({ ...lost, hiddenTable: false, system, retryAt: null, changedColumn: null })
      .success,
  )
})

test('gravar a cópia leva o visto e o querido das partes mudadas; rodar agora lê inteiro só se pedido', () => {
  const table = { source: 'TGFCAB', name: 'sankhya__notas' }
  const other = { source: 'TGFAAA', name: 'sankhya__a' }
  const body = setLakeCopy.input.body
  function changes(tables: unknown) {
    return { from: { tables: [] }, set: { tables } }
  }
  assert.deepEqual(body.parse(changes([table, other])).set.tables, [other, table])
  assert.equal(body.safeParse(changes([table, table])).success, false, 'a repeat is refused')
  assert.equal(body.safeParse(changes([{ ...table, name: 'n'.repeat(121) }])).success, false)
  assert.ok(
    body.safeParse(changes([{ ...table, name: 'Notas' }])).success,
    'a name off the pattern reaches the Hub, which answers COPY_NAME_INVALID',
  )
  assert.equal(
    body.safeParse({ from: { startDate: null }, set: { startDate: '31/01/2026' } }).success,
    false,
  )
  assert.equal(
    body.safeParse({ from: { interval: '24h' }, set: { startDate: null } }).success,
    false,
    'the seen and the wanted name the same parts',
  )
  assert.equal(body.safeParse({ from: {}, set: {} }).success, false)
  assert.ok(
    LakeCopyState.safeParse({
      tables: Array.from({ length: 61 }, (_, at) => ({ source: `T${at}`, name: `n${at}` })),
      interval: null,
      startDate: null,
      fullRead: null,
    }).success,
    'a stored copy above the limit is still read',
  )
  assert.deepEqual(RunLakeCopy.parse({}), { whole: false })
})

test('as rotas de Dados e da ligação são declaradas, e cada falha delas tem a sua frase', () => {
  const marked = failuresOf(setLakeCopy)
  for (const code of [
    'COPY_LAKE_NOT_READY',
    'COPY_RUN_OPEN',
    'COPY_NAME_TAKEN',
    'COPY_NAME_FIXED',
    'COPY_TABLE_NOT_DECLARED',
    'COPY_NAME_INVALID',
    'COPY_START_DATE_INVALID',
    'COPY_AWS_UNAVAILABLE',
    'WRITE_STALE',
  ] as const) {
    assert.ok(marked.includes(code), code)
    assert.ok(FAILURES[code].phrase.length > 0, code)
  }
  assert.deepEqual(
    [getLakeTablesOfConnection, setLakeCopy, runLakeCopy, listLakeTables, listLakeTableRuns].map(
      ({ method, path }) => `${method} ${path.replaceAll(/\{\w+\}/g, '_')}`,
    ),
    [
      'GET /api/companies/_/connections/_/lake-tables',
      'PUT /api/companies/_/connections/_/lake-copy',
      'POST /api/companies/_/connections/_/lake-copy/run',
      'GET /api/companies/_/lake-tables',
      'GET /api/companies/_/lake-tables/_/runs',
    ],
  )
  assert.equal(FAILURES.COPY_NAME_TAKEN.status, 409)
  assert.equal(FAILURES.COPY_NAME_INVALID.status, 422)
})
