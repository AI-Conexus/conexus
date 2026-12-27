import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { TreatmentRunId } from '@conexus/contracts'
import { call } from '../../../testing/test-hub.ts'
import { until } from '../../../testing/test-until.ts'
import { DAILY, PARCEIROS } from '../ingestion/test-lake-copy.ts'
import type { TreatmentEnd, TreatmentOn } from './test-treatment.ts'
import {
  built,
  closedIn,
  closedRun,
  OF_NOTAS,
  TreatTaskResult,
  treatmentOn,
  treatResult,
} from './test-treatment.ts'

const BOTH = ['silver__sankhya__notas', 'silver__sankhya__parceiros']

async function openRun(on: TreatmentOn) {
  await on.copyEnded()
  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  return run
}

function resultOf(run: string) {
  const models = BOTH.map((name) => built(name))
  return {
    kind: 'RESULT',
    result: TreatTaskResult.parse(JSON.parse(treatResult(run, models))),
  } as const
}

const HELD_MS = 300

/** The close of a run as its own transaction, the way each of the queue's reads makes it. */
function closing(on: TreatmentOn, run: TreatmentRunId, end: TreatmentEnd, held?: () => void) {
  const reads = {
    ...{ source: on.hub.connectors.copies, treatable: on.config.aws.treatable },
    identity: on.hub.identity,
  }
  return on.hub.test.database.command(on.at, async (tx) => {
    const closed = await closedIn(reads, tx, { companyId: on.companyId, run, end })
    held?.()
    if (held !== undefined) await sleep(HELD_MS)
    return closed
  })
}

/** Two closes that meet: the first holds its transaction open after writing, and the second starts then. */
async function meeting(
  on: TreatmentOn,
  run: TreatmentRunId,
  ends: readonly [TreatmentEnd, TreatmentEnd],
) {
  const written = Promise.withResolvers<void>()
  const first = closing(on, run, ends[0], written.resolve)
  await written.promise
  const second = closing(on, run, ends[1])
  return Promise.all([first, second])
}

async function writtenBy(on: TreatmentOn) {
  const [closed, ...others] = await on.treatRuns()
  assert.deepEqual(others, [])
  const modelRuns = await on.rows(`select name from treatment.model_run order by name`)
  return { closed, names: modelRuns.map((row) => row.name) }
}

test('dois fechos da mesma rodada ao mesmo tempo: uma linha fechada, um model_run por modelo, e o segundo vê a rodada já fechada', async (t) => {
  const on = await treatmentOn(t)
  const run = await openRun(on)
  const end = resultOf(run.id)

  const answers = await meeting(on, run.id, [end, end])

  assert.deepEqual(
    answers.map((answer) => answer === null),
    [false, true],
  )
  const { closed, names } = await writtenBy(on)
  assert.deepEqual([closed?.state, closed?.failure], ['DONE', null])
  assert.deepEqual(names, BOTH)
})

test('o resultado e a parada da tarefa se encontram: quem fecha primeiro vale, o segundo não grava nada, e a parada que perde não apaga os modelos', async (t) => {
  const on = await treatmentOn(t)
  const run = await openRun(on)
  const lost = { kind: 'LOST', cause: 'ECS_STOPPED' } as const

  const answers = await meeting(on, run.id, [resultOf(run.id), lost])

  assert.deepEqual(
    answers.map((answer) => answer === null),
    [false, true],
  )
  const { closed, names } = await writtenBy(on)
  assert.deepEqual([closed?.state, closed?.failure, names], ['DONE', null, BOTH])
})

async function consuming(t: TestContext, on: TreatmentOn) {
  t.after(() => on.hub.lakeRuns.queue.stop())
  await on.hub.lakeRuns.queue.start()
}

test('a parada da tarefa fecha pelo objeto: com saída 0 a rodada fecha DONE com os modelos; o sucesso com saída diferente de 0 fecha TREAT_TASK_STOPPED sem gravar modelo', async (t) => {
  const on = await treatmentOn(t)
  const crashed = await openRun(on)
  on.leaves(
    crashed.id,
    treatResult(
      crashed.id,
      BOTH.map((name) => built(name)),
    ),
    1,
  )
  await consuming(t, on)
  await until(async () => (await on.treatRuns()).every((run) => run.state !== 'RUNNING'), 'closed')
  const [failed] = await on.treatRuns()
  assert.deepEqual(
    [failed?.id, failed?.state, failed?.failure],
    [crashed.id, 'FAILED', 'TREAT_TASK_STOPPED'],
  )
  assert.deepEqual(await on.rows(`select name from treatment.model_run`), [])

  await on.copyEnded(['sankhya__notas'])
  const [, run] = await on.treatRuns()
  assert.ok(run !== undefined)
  on.leaves(
    run.id,
    treatResult(
      run.id,
      BOTH.map((name) => built(name)),
    ),
  )
  await until(
    async () => (await on.treatRuns()).every((each) => each.state !== 'RUNNING'),
    'closed',
  )
  await on.hub.treatment.idle()
  const [, closed] = await on.treatRuns()
  assert.deepEqual([closed?.id, closed?.state, closed?.failure], [run.id, 'DONE', null])
  const modelRuns = await on.rows(`select name, status from treatment.model_run order by name`)
  assert.deepEqual(
    modelRuns,
    BOTH.map((name) => ({ name, status: 'BUILT' })),
  )
})

test('a medida do motor: o que a tarefa leu e o tempo ficam na rodada, com o papel da empresa', async (t) => {
  const on = await treatmentOn(t)
  const run = await openRun(on)
  const end = resultOf(run.id)
  const measure = { scannedBytes: 2048, engineMs: 1500 }

  await closing(on, run.id, { ...end, result: { ...end.result, measure } })

  const rows = await on.rows('select data_read_bytes, engine_ms from treatment.run')
  assert.deepEqual(rows, [{ data_read_bytes: '2048', engine_ms: '1500' }])
})

test('uma versão aprovada no meio da rodada não é a que a rodada construiu: o model_run guarda a versão da especificação', async (t) => {
  const on = await treatmentOn(t)
  const model = await on.proposed(OF_NOTAS)
  await on.approved(model.id, model.version)
  const run = await openRun(on)
  await on.hub.treatment.idle()
  const specified = on.specIn(run.id).models.find(({ name }) => name === 'gold__venda')
  assert.equal(specified?.sql, OF_NOTAS)
  const next = await on.changed(model.id, `${OF_NOTAS} where nunota > 0`)
  await on.approved(model.id, next)
  const models = [...BOTH, 'gold__venda'].map((name) => built(name))
  const result = TreatTaskResult.parse(JSON.parse(treatResult(run.id, models)))

  await closing(on, run.id, { kind: 'RESULT', result })

  const rows = await on.rows(
    `select version.number from treatment.model_run run
     join treatment.version version on version.id = run.version_id where run.name = 'gold__venda'`,
  )
  assert.deepEqual(rows, [{ number: 1 }])
})

function silverIn(on: TreatmentOn) {
  return on.aws
    .tables()
    .filter((table) => table.startsWith('silver/'))
    .sort()
}

/** The open run's task writes its two tables, as its swap does, and the run closes by its result. */
async function writesAndEnds(t: TestContext, on: TreatmentOn, run: string) {
  on.aws.seedTables('silver/sankhya__notas', 'silver/sankhya__parceiros')
  on.leaves(
    run,
    treatResult(
      run,
      BOTH.map((name) => built(name)),
    ),
  )
  if (!on.hub.lakeRuns.queue.reading()) await consuming(t, on)
  await closedRun(on, run)
}

for (const [exit, leave, left] of [
  [
    'tirada da cópia',
    (on: TreatmentOn) => on.put(on.connection, { tables: [PARCEIROS], ...DAILY }),
    ['silver/sankhya__parceiros'],
  ],
  [
    'de uma ligação desligada',
    (on: TreatmentOn) =>
      call(on.hub, on.ana, 'DELETE', `/api/companies/${on.companyId}/connections/${on.connection}`),
    [],
  ],
] as const) {
  test(`uma tabela ${exit} com o tratamento aberto não volta ao lago quando ele termina`, async (t) => {
    const on = await treatmentOn(t)
    const run = await openRun(on)
    const answered = await leave(on)
    assert.equal(answered.statusCode, 200, answered.body)

    await writesAndEnds(t, on, run.id)

    assert.deepEqual(silverIn(on), left)
  })
}

test('com a AWS recusando apagar a tabela tirada, a rodada fica aberta, e o fecho seguinte a apaga', async (t) => {
  const aws = { silent: false }
  const on = await treatmentOn(t, {
    tables: (real) => ({
      ...real,
      drop: async (...asked) => (aws.silent ? { kind: 'NO_ANSWER' } : real.drop(...asked)),
    }),
  })
  const run = await openRun(on)
  assert.equal((await on.put(on.connection, { tables: [PARCEIROS], ...DAILY })).statusCode, 200)
  on.aws.seedTables('silver/sankhya__notas')
  on.leaves(
    run.id,
    treatResult(
      run.id,
      BOTH.map((name) => built(name)),
    ),
  )

  aws.silent = true
  await on.hub.treatment.sweepAll()
  assert.equal((await on.treatRuns())[0]?.state, 'RUNNING')
  aws.silent = false
  await on.hub.treatment.sweepAll()

  assert.equal((await on.treatRuns())[0]?.state, 'DONE')
  assert.deepEqual(silverIn(on), [])
})

test('tirar da cópia e a tarefa morrer no meio da troca não deixa no lago a candidata nem a antiga renomeada', async (t) => {
  const on = await treatmentOn(t)
  const run = await openRun(on)
  assert.equal((await on.put(on.connection, { tables: [PARCEIROS], ...DAILY })).statusCode, 200)
  // What a swap leaves beside `notas` when its task stops half way (`swap.py`).
  on.aws.seedTables('silver/0n_sankhya__notas', 'silver/0v_sankhya__notas')

  on.aws.endTask(on.taskOf(run.id).arn, 'EXITED', 137)
  await on.hub.treatment.sweepAll()

  assert.equal((await on.treatRuns())[0]?.state, 'FAILED')
  assert.deepEqual(silverIn(on), [])
})

test('desligar a única ligação e reiniciar o Hub com o tratamento aberto: a rodada fecha e as tabelas não ficam no lago', async (t) => {
  const on = await treatmentOn(t)
  const run = await openRun(on)
  const url = `/api/companies/${on.companyId}/connections/${on.connection}`
  assert.equal((await call(on.hub, on.ana, 'DELETE', url)).statusCode, 200)
  on.aws.seedTables('silver/sankhya__notas', 'silver/sankhya__parceiros')
  on.leaves(
    run.id,
    treatResult(
      run.id,
      BOTH.map((name) => built(name)),
    ),
  )

  await on.hub.treatment.sweepAll()

  assert.equal((await on.treatRuns())[0]?.state, 'DONE')
  assert.deepEqual(silverIn(on), [])
})

test('a cópia recomeça por outra conta com o tratamento aberto: o que a rodada escreveu dos dados antigos sai no fecho', async (t) => {
  const on = await treatmentOn(t)
  const run = await openRun(on)
  await on.hub.test.asOwner(`update copies.lake_copy set copied_account = 'outra'`)
  assert.equal((await on.run(on.connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  on.aws.seedTables('silver/sankhya__notas', 'silver/sankhya__parceiros')
  on.leaves(
    run.id,
    treatResult(
      run.id,
      BOTH.map((name) => built(name)),
    ),
  )

  await on.hub.treatment.sweepAll()

  assert.equal((await on.treatRuns())[0]?.state, 'DONE')
  assert.deepEqual(silverIn(on), [])
})

test('depois de a cópia recomeçar e terminar, o tratamento é pedido outra vez', async (t) => {
  const on = await treatmentOn(t)
  await on.copyEnded()
  const [first] = await on.treatRuns()
  assert.ok(first !== undefined)
  await closing(on, first.id, resultOf(first.id))
  await on.hub.test.asOwner(`update copies.lake_copy set copied_account = 'outra'`)

  await on.copyEnded()

  assert.equal((await on.treatRuns()).length, 2)
})
