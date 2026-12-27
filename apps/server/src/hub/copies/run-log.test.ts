import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DataRunLog } from '@conexus/contracts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, read } from './test-lake-list.ts'
import { closed, opened, openRun } from './test-lake-rounds.ts'

// Registro (#2197, critério 17): só as linhas de código conhecido, como a pessoa lê a rodada.
const AT = '2026-12-10T13:00:00.000Z'
const TASK =
  'arn:aws:ecs:us-east-1:000000000000:task/conexus-copia/00000000000000000000000000000abc'

async function ranWith(on: On, connection: string, task: string | null) {
  const run = await openRun(on, connection)
  await closed(on, connection, { kind: 'COMPLETE' }, [])
  await on.rows(
    `update copies.lake_run set started_at = $2, task_arn = $3, ended_at = $2::timestamptz + interval '2 minutes' where id = $1`,
    [run, AT, task],
  )
  // A table is marked before the round that carries it: moving the round back moves the mark too.
  await on.rows(`update copies.lake_table set marked_at = $1::timestamptz - interval '1 hour'`, [
    AT,
  ])
  return run
}

function logOf(on: On, run: string, who = on.ana, kind = 'copy') {
  return read(on, `/api/companies/${on.companyId}/data-runs/${kind}/${run}/log`, who)
}

async function linesOf(on: On, run: string, who = on.ana) {
  const answered = await logOf(on, run, who)
  assert.equal(answered.statusCode, 200, answered.body)
  return DataRunLog.parse(answered.json())
}

test('registro: só as linhas JSON de código conhecido, sem frase nem valor que possa citar uma célula', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const run = await ranWith(on, matriz, TASK)
  on.aws.putLog(
    TASK,
    AT,
    'Traceback: segredo',
    { event: 'INVENTADO', table: NOTAS.name },
    { event: 'PUBLISHED', table: NOTAS.name, rows: 4, runId: run },
    { event: 'RUN_UNEXPLAINED', runId: run, error: 'linha 1: valor "segredo"' },
    { event: 'PUBLISH_FAILED', table: NOTAS.name },
  )

  assert.deepEqual(await linesOf(on, run), {
    kind: 'LINES',
    lines: [
      { at: AT, code: 'PUBLISHED', fields: { table: NOTAS.name, rows: 4 } },
      { at: AT, code: 'RUN_UNEXPLAINED', fields: {} },
      { at: AT, code: 'PUBLISH_FAILED', fields: { table: NOTAS.name } },
    ],
  })
  // The newest events, so a long stream keeps its failure.
  assert.deepEqual(on.aws.logFromHead(), [false])
})

test('registro: a causa de uma gravação que falhou chega, por códigos e nomes', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const run = await ranWith(on, matriz, TASK)
  const table = NOTAS.name
  on.aws.putLog(
    TASK,
    AT,
    { event: 'WRITE_FAILED', table, cause: 'CommitFailedException' },
    { event: 'UPDATE_FAILED', table, athena: 2, cause: null },
    { event: 'PUBLISH_FAILED', table, reason: 'UniqueViolation', sqlstate: '23505' },
  )

  assert.deepEqual(await linesOf(on, run), {
    kind: 'LINES',
    lines: [
      { at: AT, code: 'WRITE_FAILED', fields: { table, cause: 'CommitFailedException' } },
      { at: AT, code: 'UPDATE_FAILED', fields: { table, athena: 2 } },
      {
        at: AT,
        code: 'PUBLISH_FAILED',
        fields: { table, reason: 'UniqueViolation', sqlstate: '23505' },
      },
    ],
  })
})

test('registro: sem fluxo no CloudWatch ou sem tarefa, está indisponível', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const gone = await ranWith(on, matriz, TASK)

  assert.deepEqual(await linesOf(on, gone), { kind: 'UNAVAILABLE' })
  await on.rows('update copies.lake_run set task_arn = null where id = $1', [gone])
  assert.deepEqual(await linesOf(on, gone), { kind: 'UNAVAILABLE' })
})

test('registro: quem não lê a rodada não a acha, e quem lê uma tabela não vê a linha da outra', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  const run = await ranWith(on, matriz, TASK)
  on.aws.putLog(
    TASK,
    AT,
    { event: 'PUBLISHED', table: NOTAS.name },
    { event: 'PUBLISHED', table: PARCEIROS.name },
    { event: 'TREAT_SWAP_BACK_FAILED', table: NOTAS.name.replace('__', '.') },
  )
  const caio = await on.member('Caio', 'member')
  const bia = await on.member('Bia', 'member')
  const notas = named(await listed(on), NOTAS.name)
  const onlyNotas = { ...NO_LAKE, bronze: { kind: 'TABLES', tables: [notas.id] } }
  const grants = grantsOf(on.hub, on.companyId)
  const given = await grants.lake(on.ana, { kind: 'PERSON', personId: bia.id }, onlyNotas)
  assert.equal(given.statusCode, 204, given.body)

  const refused = await logOf(on, run, caio)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  const other = await logOf(on, run, on.ana, 'treatment')
  assert.deepEqual([other.statusCode, codeOf(other)], [404, 'NOT_FOUND'])
  const mine = await linesOf(on, run, bia)
  assert.deepEqual(mine.kind === 'LINES' && mine.lines.map((line) => line.fields.table), [
    NOTAS.name,
    NOTAS.name.replace('__', '.'),
  ])
})
