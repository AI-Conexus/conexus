import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { listTreatedTableRuns } from '@conexus/hub-api'
import { call } from '../identity/test-hub.ts'
import type { TreatmentOn } from './test-treatment.ts'
import {
  built,
  OF_NOTAS,
  TreatTaskResult,
  tableOf,
  tableRuns,
  treatmentOn,
  treatResult,
} from './test-treatment.ts'

const NOT_NULL = { id: 'sem_nulo', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' } as const
const RELATION = {
  id: 'parceiro_existe',
  level: 'WARN',
  kind: 'RELATIONSHIP',
  column: 'codparc',
  to: { layer: 'silver', table: 'sankhya__parceiros', column: 'codparc' },
}

type Planted = Readonly<{ name: string; status: 'BUILT' | 'HELD'; hours: number; tests: object[] }>

/** A closed run of the company's lake, `hours` ago, with one model run. */
async function plant(on: TreatmentOn, run: Planted) {
  const [lake] = await on.rows('select lake_id from lake.company_lake')
  const id = randomUUID()
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at)
     values ($1, $2, $3, 'NOW', 'DONE', '[]', 1, now() - make_interval(hours => $4), now() - make_interval(hours => $4))`,
    [id, on.companyId, Object(lake).lake_id, run.hours],
  )
  await on.rows(
    `insert into treatment.model_run (run_id, company_id, name, status, rows, tests)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      on.companyId,
      run.name,
      run.status,
      run.status === 'BUILT' ? 3 : null,
      JSON.stringify(run.tests),
    ],
  )
  const [ended] = await on.rows(`select ended_at from treatment.run where id = $1`, [id])
  return new Date(Object(ended).ended_at).toISOString()
}

test('os testes na especificação: a lista mostra os testes do molde e os da versão ligada, cada um com o último resultado, ou nenhum', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS, 'venda', [NOT_NULL])
  await on.approved(venda.id, venda.version)
  await on.changed(venda.id, OF_NOTAS, undefined, [])

  const before = await on.listed()
  const notas = tableOf(before, 'silver', 'sankhya__notas')
  assert.deepEqual(
    notas.tests.map(({ test: each, origin, last }) => [each.id, origin, last]),
    [
      ['chave_nao_vazia_nunota', 'MOLD', null],
      ['chave_unica', 'MOLD', null],
      ['parceiro_existe', 'MOLD', null],
    ],
  )
  assert.deepEqual(notas.tests[2]?.test, RELATION, 'the relation names the lake table')
  const gold = tableOf(before, 'gold', 'venda')
  assert.deepEqual(gold.tests, [{ test: NOT_NULL, origin: 'VERSION', last: null }])
  assert.deepEqual([notas.lastBuiltAt, gold.lastBuiltAt], [null, null])

  await plant(on, {
    name: 'silver__sankhya__notas',
    status: 'BUILT',
    hours: 3,
    tests: [{ id: 'chave_unica', outcome: 'PASS' }],
  })
  await plant(on, {
    name: 'gold__venda',
    status: 'BUILT',
    hours: 2,
    tests: [{ id: 'sem_nulo', outcome: 'FAIL', failures: 4 }],
  })
  const after = await on.listed()
  const ran = tableOf(after, 'silver', 'sankhya__notas')
  assert.deepEqual(
    ran.tests.map(({ last }) => last),
    [null, { id: 'chave_unica', outcome: 'PASS' }, null],
  )
  assert.deepEqual(
    tableOf(after, 'gold', 'venda').tests.map(({ last }) => last),
    [{ id: 'sem_nulo', outcome: 'FAIL', failures: 4 }],
  )
  const response = await tableRuns(on, 'gold', 'venda')
  assert.equal(response.statusCode, 200, response.body)
  const [run] = listTreatedTableRuns.success.body.parse(response.json())
  const shown = run?.result
  assert.ok(shown?.status === 'BUILT')
  assert.deepEqual(shown.tests, [{ id: 'sem_nulo', outcome: 'FAIL', failures: 4 }])
})

test('lastBuiltAt: com a última rodada retida, a linha traz o fim da última rodada que construiu; construída ou sem rodada boa, não traz', async (t) => {
  const on = await treatmentOn(t)
  const built = await plant(on, {
    name: 'silver__sankhya__notas',
    status: 'BUILT',
    hours: 5,
    tests: [],
  })
  await plant(on, {
    name: 'silver__sankhya__notas',
    status: 'HELD',
    hours: 1,
    tests: [{ id: 'chave_unica', outcome: 'FAIL', failures: 1 }],
  })
  await plant(on, {
    name: 'silver__sankhya__parceiros',
    status: 'HELD',
    hours: 1,
    tests: [{ id: 'chave_unica', outcome: 'FAIL', failures: 1 }],
  })
  await plant(on, { name: 'gold__venda', status: 'BUILT', hours: 4, tests: [] })

  await on.proposed(OF_NOTAS)
  const view = await on.listed()
  const notas = tableOf(view, 'silver', 'sankhya__notas')
  assert.equal(notas.lastRun?.status, 'HELD')
  assert.equal(notas.lastBuiltAt, built, 'the end of the BUILT run, not the HELD one')
  const held = notas.lastRun?.status === 'HELD' ? notas.lastRun.tests : null
  assert.deepEqual(held, [{ id: 'chave_unica', outcome: 'FAIL', failures: 1 }])
  assert.deepEqual(
    notas.tests.map(({ last }) => last?.outcome ?? null),
    [null, 'FAIL', null],
  )
  assert.equal(tableOf(view, 'silver', 'sankhya__parceiros').lastBuiltAt, null, 'never built')
  const venda = tableOf(view, 'gold', 'venda')
  assert.equal(venda.lastRun?.status, 'BUILT')
  assert.equal(venda.lastBuiltAt, null, 'the last run built')
})

test('rodadas de uma tabela da Prata ou do Ouro, da mais nova à mais antiga', async (t) => {
  const on = await treatmentOn(t)
  const { id, version } = await on.proposed(OF_NOTAS)
  await on.approved(id, version)
  const refs = [
    ['silver', 'sankhya__notas', 'silver__sankhya__notas'],
    ['gold', 'venda', 'gold__venda'],
  ] as const
  const tests = [{ id: 'sem_nulo', outcome: 'FAIL', failures: 2 }]
  const closed = []
  for (const status of ['BUILT', 'HELD']) {
    await on.copyEnded()
    const run = (await on.treatRuns()).at(-1)
    assert.ok(run?.state === 'RUNNING')
    const models = refs.map(([, , name], i) =>
      status === 'BUILT' ? built(name, i + 3) : { name, status, tests },
    )
    const result = TreatTaskResult.parse(JSON.parse(treatResult(run.id, models)))
    await on.hub.treatment.hooks.closeStopped(on.companyId, run.id, { exitCode: 0, result })
    const [row] = await on.rows('select started_at, ended_at from treatment.run where id = $1', [
      run.id,
    ])
    assert.ok(row?.started_at instanceof Date && row.ended_at instanceof Date)
    const startedAt = row.started_at.toISOString()
    const at = row.ended_at.toISOString()
    assert.ok(startedAt < at)
    closed.push({ run: run.id, startedAt, at })
  }
  const [first, second] = closed
  assert.ok(first && second)
  for (const [i, [layer, table]] of refs.entries()) {
    const response = await tableRuns(on, layer, table)
    assert.equal(response.statusCode, 200, response.body)
    assert.deepEqual(response.json(), [
      {
        run: second.run,
        startedAt: second.startedAt,
        result: { status: 'HELD', at: second.at, tests },
      },
      {
        run: first.run,
        startedAt: first.startedAt,
        result: { status: 'BUILT', at: first.at, rows: i + 3, tests: [] },
      },
    ])
  }
  const model = await call(on.hub, on.ana, 'GET', `${on.models}/${id}`)
  assert.equal(model.statusCode, 200, model.body)
  assert.equal(Object.hasOwn(model.json(), 'runs'), false)
})

test('rodadas de uma tabela: oculta ausência e falta de acesso, e recusa Bronze', async (t) => {
  const on = await treatmentOn(t)
  const developer = await on.member('Davi', 'developer')
  const denied = await tableRuns(on, 'silver', 'sankhya__notas', developer)
  assert.equal(denied.statusCode, 404, denied.body)
  const { traceId: deniedTrace, ...deniedProblem } = denied.json()
  assert.equal(typeof deniedTrace, 'string')
  assert.equal(deniedProblem.code, 'NOT_FOUND')
  assert.deepEqual(Object.keys(deniedProblem).sort(), ['code', 'status', 'title', 'type'])
  for (const layer of ['silver', 'gold']) {
    const missing = await tableRuns(on, layer, 'ausente')
    assert.equal(missing.statusCode, 404, `${layer}: ${missing.body}`)
    const { traceId, ...problem } = missing.json()
    assert.equal(typeof traceId, 'string')
    assert.deepEqual(problem, deniedProblem)
  }
  const bronze = await tableRuns(on, 'bronze', 'sankhya__notas')
  assert.deepEqual([bronze.statusCode, bronze.json().code], [400, 'REQUEST_MALFORMED'])
  for (const layer of ['silver', 'bronze']) {
    const malformed = await tableRuns(on, layer, 'not-a-table-name')
    assert.deepEqual([malformed.statusCode, malformed.json().code], [404, 'NOT_FOUND'])
  }
})
