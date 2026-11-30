import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProjectId } from '@conexus/hub-api'
import {
  lakeRunOn,
  PUBLISHER_PASSWORD,
  publishing,
  queued,
  roundsOf,
  specOf,
  testClock,
} from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya_notas' }
const PARCEIROS = { source: 'TGFPAR', name: 'sankhya_parceiros' }
const PEDIDOS = ProjectId.parse(`P${'1'.repeat(31)}`)
const ESTOQUE = ProjectId.parse(`P${'2'.repeat(31)}`)
const PEDIDOS_NOTAS = {
  projectId: PEDIDOS,
  dataset: { alias: 'notas', table: NOTAS.name, columns: ['nunota'] },
}

/** The first day of the month `back` months before the round began, UTC, as a date. */
function monthsBefore(order: number, back: number) {
  const began = new Date(order)
  const day = new Date(Date.UTC(began.getUTCFullYear(), began.getUTCMonth() - back, 1))
  return day.toISOString().slice(0, 10)
}

test('o plano leva as publicações da rodada: uma linha por app e tabela, e o endereço só no parâmetro', async (t) => {
  const asked: string[][] = []
  const parceiros = {
    alias: 'parceiros',
    table: PARCEIROS.name,
    columns: ['codparc', 'nomeparc'],
    window: { column: 'dtalter', months: 3 },
  }
  const datasets = [PEDIDOS_NOTAS, { projectId: ESTOQUE, dataset: parceiros }]
  const on = await lakeRunOn(t, testClock(), publishing(datasets, asked))
  const connection = await on.copied([NOTAS, PARCEIROS])
  const run = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  assert.deepEqual(
    asked,
    [[NOTAS.name, PARCEIROS.name]],
    'every table of the round, changed or not',
  )
  const spec = specOf(on, run)
  const { account, region } = on.config.aws
  const key = `${on.companyId}/runs/${run}-publish.json`
  assert.equal(new URL(spec.publish?.database ?? '').password, PUBLISHER_PASSWORD)
  assert.equal(spec.publish?.plan, `s3://conexus-estado-${account}-${region}/${key}`)
  const written = on.aws.objects().get(`conexus-estado-${account}-${region}/${key}`)
  assert.ok(written !== undefined, 'the plan is in the state bucket, beside the result')
  assert.deepEqual(JSON.parse(written), {
    tables: [
      {
        lake: NOTAS.name,
        schema: `dados_${PEDIDOS}`,
        table: 'notas',
        shadow: 'notas__cx',
        columns: ['nunota'],
        since: null,
      },
      {
        lake: PARCEIROS.name,
        schema: `dados_${ESTOQUE}`,
        table: 'parceiros',
        shadow: 'parceiros__cx',
        columns: ['codparc', 'nomeparc'],
        since: { column: 'dtalter', from: monthsBefore(spec.order, 2) },
      },
    ],
  })
  assert.equal(written.includes(PUBLISHER_PASSWORD), false, 'the plan holds no address')
  assert.equal(JSON.stringify(on.lines).includes(PUBLISHER_PASSWORD), false, 'no line does')
})

test('o plano sem app que leia a rodada: nada a publicar e nenhum objeto', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS])
  const run = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  assert.equal(specOf(on, run).publish, null)
  assert.deepEqual([...on.aws.objects().keys()], [])
})

test('o corte vem do início da rodada: o primeiro dia do mês, meses - 1 antes', async (t) => {
  const datasets = [1, 13].map((months) => ({
    ...PEDIDOS_NOTAS,
    dataset: {
      ...PEDIDOS_NOTAS.dataset,
      alias: `notas_${months}`,
      window: { column: 'dtneg', months },
    },
  }))
  const on = await lakeRunOn(t, testClock(), publishing(datasets))
  const connection = await on.copied([NOTAS])
  const run = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  const { order } = specOf(on, run)
  const [plan] = [...on.aws.objects().values()]
  assert.deepEqual(
    JSON.parse(plan ?? '').tables.map((table: { since: unknown }) => table.since),
    [
      { column: 'dtneg', from: monthsBefore(order, 0) },
      { column: 'dtneg', from: monthsBefore(order, 12) },
    ],
  )
})

test('a lista das publicações que não chega ao S3 fecha a rodada sem iniciar a tarefa', async (t) => {
  const on = await lakeRunOn(t, testClock(), publishing([PEDIDOS_NOTAS]))
  on.aws.silenceObjects({ puts: 10 })
  const connection = await on.copied([NOTAS])
  queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  assert.deepEqual(on.aws.tasks(), [])
  const [round] = await roundsOf(on, connection)
  assert.equal(round?.code, 'COPY_LAKE_UNAVAILABLE')
})
