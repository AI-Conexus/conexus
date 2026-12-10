import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leave, PARCEIROS, result, running, silenceDelete } from './test-lake-queue.ts'
import { completed, heldStart, lakeRunOn, queued, roundsOf } from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas' }

test('a varredura: a rodada aberta cuja tarefa parou, que a AWS não conhece ou que passou de 48 horas fecha antes da nova', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([{ ...NOTAS, done: true }])
  const lost = { outcome: 'ERROR', code: 'COPY_TASK_LOST' }

  const stopped = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  const [task] = on.aws.tasks()
  assert.ok(task !== undefined)
  assert.deepEqual(await on.runs.iniciarRodada(on.at, connection, 'CLOCK'), {
    kind: 'ALREADY_RUNNING',
  })
  on.aws.endTask(task.arn)
  const afterStop = queued(await on.runs.iniciarRodada(on.at, connection, 'CLOCK'))
  await on.runs.idle()
  const parameter = `/conexus/copia/${on.companyId}/${stopped}`
  assert.equal(on.aws.parameters().includes(parameter), false, 'the swept round lost its parameter')

  await completed(on, afterStop)
  const unknown = crypto.randomUUID()
  await on.rows(
    `insert into copies.lake_run (id, company_id, connection_id, started_at, whole, attempt)
     values ($1, $2, $3, now(), false, 1)`,
    [unknown, on.companyId, connection],
  )
  const afterUnknown = queued(await on.runs.iniciarRodada(on.at, connection, 'CLOCK'))
  await on.runs.idle()

  await completed(on, afterUnknown)
  const old = crypto.randomUUID()
  await on.rows(
    `insert into copies.lake_run (id, company_id, connection_id, started_at, whole, attempt, task_arn)
     values ($1, $2, $3, now() - interval '49 hours', false, 1, $4)`,
    [old, on.companyId, connection, on.aws.tasks().at(-1)?.arn],
  )
  queued(await on.runs.iniciarRodada(on.at, connection, 'CLOCK'))
  await on.runs.idle()

  const rounds = await roundsOf(on, connection)
  const byId = new Map(rounds.map((row) => [row.id, { outcome: row.outcome, code: row.code }]))
  assert.deepEqual(byId.get(stopped), lost, 'the task AWS says stopped')
  assert.deepEqual(byId.get(unknown), lost, 'no task AWS knows by its startedBy')
  assert.deepEqual(byId.get(old), lost, 'open past 48 hours, its task still running')
  assert.equal(on.lines.filter(({ message }) => message === 'COPY_RUN_SWEPT').length, 3)
})

test('a varredura lê o objeto da tarefa parada: o resultado deixado fecha a rodada com ele; o sucesso com saída diferente de 0 fecha COPY_TASK_LOST', async (t) => {
  const on = await lakeRunOn(t)
  const whole = await running(on, [NOTAS], 'Matriz')
  const crashed = await running(on, [PARCEIROS], 'Filial')
  leave(on, whole.run, result(whole.run))
  on.aws.endTask(whole.arn, 'EXITED', 0)
  leave(on, crashed.run, result(crashed.run))
  on.aws.endTask(crashed.arn, 'EXITED', 1)

  for (const connection of [whole.connection, crashed.connection]) {
    queued(await on.runs.iniciarRodada(on.at, connection, 'CLOCK'))
  }
  await on.runs.idle()
  const rounds = new Map(
    [...(await roundsOf(on, whole.connection)), ...(await roundsOf(on, crashed.connection))].map(
      (row) => [row.id, row],
    ),
  )
  assert.deepEqual(
    [rounds.get(whole.run)?.outcome, rounds.get(whole.run)?.code],
    ['COMPLETE', null],
  )
  assert.deepEqual(
    [rounds.get(crashed.run)?.outcome, rounds.get(crashed.run)?.code],
    ['ERROR', 'COPY_TASK_LOST'],
  )
  assert.equal(on.lines.filter(({ message }) => message === 'COPY_RUN_SWEPT').length, 2)
})

test('a varredura não fecha pelo objeto que a AWS não respondeu: a rodada segue aberta e a varredura seguinte a fecha com o resultado', async (t) => {
  const on = await lakeRunOn(t)
  const done = await running(on, [NOTAS], 'Matriz')
  leave(on, done.run, result(done.run))
  on.aws.endTask(done.arn, 'EXITED', 0)

  on.aws.silenceObjects({ gets: 3 })
  assert.equal(
    (await on.runs.iniciarRodada(on.at, done.connection, 'CLOCK')).kind,
    'ALREADY_RUNNING',
  )
  await on.runs.idle()
  assert.deepEqual(
    (await roundsOf(on, done.connection)).map(({ outcome }) => outcome),
    [null],
    'a read AWS did not answer closed nothing',
  )

  on.aws.silenceObjects({ gets: 0 })
  queued(await on.runs.iniciarRodada(on.at, done.connection, 'CLOCK'))
  await on.runs.idle()
  const [first] = await roundsOf(on, done.connection)
  assert.deepEqual([first?.id, first?.outcome], [done.run, 'COMPLETE'])
})

test('o parâmetro que o fecho da partida deixou: a varredura do disparo seguinte o apaga', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS])
  function parameterOf(run: string) {
    return `/conexus/copia/${on.companyId}/${run}`
  }
  on.aws.start.script('RunTask', 'REFUSED')
  silenceDelete(on)
  const refused = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  assert.deepEqual(await roundsOf(on, connection), [
    { id: refused, task_arn: null, outcome: 'ERROR', code: 'COPY_LAKE_UNAVAILABLE' },
  ])
  assert.deepEqual(on.aws.parameters(), [parameterOf(refused)], 'the close left it')

  const next = queued(await on.runs.iniciarRodada(on.at, connection, 'CLOCK'))
  await on.runs.idle()
  assert.deepEqual(on.aws.parameters(), [parameterOf(next)])
})

test('a varredura não fecha a rodada que acabou de abrir: a partida que entra na fila enquanto a AWS responde segue, e o segundo disparo não abre outra', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([{ ...NOTAS, done: true }])
  const { runs, ...held } = heldStart(t, on)

  held.arm()
  const first = runs.iniciarRodada(on.at, connection, 'NOW')
  await held.reaching
  const second = await runs.iniciarRodada(on.at, connection, 'CLOCK')
  const run = queued(await first)
  await runs.idle()

  assert.deepEqual(second, { kind: 'ALREADY_RUNNING' })
  const rounds = await roundsOf(on, connection)
  assert.deepEqual(
    rounds.filter((row) => row.outcome === null).map((row) => row.id),
    [run],
    'the first round stays open',
  )
  assert.equal(on.aws.tasks().length, 1, 'one task copies the connection')
})
