import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProjectId } from '@conexus/contracts'
import {
  lakeRunOn,
  PUBLISHER_PASSWORD,
  publishedAt,
  publishing,
  queued,
  roundsOf,
  specOf,
  testClock,
} from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas' }
const PARCEIROS = { source: 'TGFPAR', name: 'sankhya__parceiros' }
const PEDIDOS = ProjectId.parse(`P${'1'.repeat(31)}`)
const ESTOQUE = ProjectId.parse(`P${'2'.repeat(31)}`)
const PEDIDOS_NOTAS = {
  projectId: PEDIDOS,
  dataset: { alias: 'notas', table: NOTAS.name, columns: ['nunota'] },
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
  const plan = JSON.parse(written)
  const cut = plan.tables[1]?.since?.from
  assert.match(cut, /^\d{4}-\d{2}-01$/, 'a first day; which one, the cut test fixes')
  assert.deepEqual(plan, {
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
        since: { column: 'dtalter', from: cut },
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
  const datasets = [1, 3, 13].map((months) => ({
    ...PEDIDOS_NOTAS,
    dataset: {
      ...PEDIDOS_NOTAS.dataset,
      alias: `notas_${months}`,
      window: { column: 'dtneg', months },
    },
  }))
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS])
  // The last instant of a month, far from today: a cut by the wall clock lands elsewhere.
  const order = Date.UTC(2026, 0, 31, 23, 59, 59, 999)
  const tables = await publishedAt(on, connection, publishing(datasets), order)
  assert.deepEqual(
    tables.map((table) => table.since),
    [
      { column: 'dtneg', from: '2026-01-01' },
      { column: 'dtneg', from: '2025-11-01' },
      { column: 'dtneg', from: '2025-01-01' },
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
