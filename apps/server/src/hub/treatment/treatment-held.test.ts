import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  built,
  closedIn,
  closedRun,
  consuming,
  linesOf,
  TreatTaskResult,
  tableOf,
  treatmentOn,
  treatResult,
} from './test-treatment.ts'

const BOTH = ['tratado__sankhya_notas', 'tratado__sankhya_parceiros']

test('duas rodadas depois de um HELD: o resultado grava o modelo como HELD sem linhas, o repetido não grava nada, e a cópia seguinte e o Tratar agora abrem rodada com o modelo retido', async (t) => {
  const on = await treatmentOn(t)
  await on.copyEnded()
  const [first] = await on.treatRuns()
  assert.ok(first !== undefined)
  const held = {
    name: 'tratado__sankhya_notas',
    status: 'HELD',
    tests: [{ id: 'sem_nulo', outcome: 'FAIL', failures: 2 }],
  }
  on.leaves(first.id, treatResult(first.id, [held, built('tratado__sankhya_parceiros', 4)]))
  await consuming(t, on)
  await closedRun(on, first.id)
  await on.hub.treatment.idle()

  function written() {
    return on.rows(
      `select name, status, rows, failure, line from treatment.model_run order by name`,
    )
  }
  const expected = [
    { name: held.name, status: 'HELD', rows: null, failure: null, line: null },
    { name: 'tratado__sankhya_parceiros', status: 'BUILT', rows: 4, failure: null, line: null },
  ]
  assert.deepEqual(await written(), expected)
  assert.deepEqual(
    linesOf(on, 'TREATMENT_RUN_CLOSED').map(({ built, held, failed, skipped }) => ({
      built,
      held,
      failed,
      skipped,
    })),
    [{ built: 1, held: 1, failed: 0, skipped: 0 }],
  )
  const shown = tableOf(await on.listed(), 'tratado', 'sankhya_notas')
  assert.equal(shown.lastRun?.status, 'HELD')

  const again = TreatTaskResult.parse(
    JSON.parse(treatResult(first.id, [held, built('tratado__sankhya_parceiros', 4)])),
  )
  const reads = {
    ...{ source: on.hub.connectors.copies, treatable: on.config.aws.treatable },
    identity: on.hub.identity,
  }
  const repeated = await on.hub.test.database.command(on.at, (tx) =>
    closedIn(reads, tx, {
      companyId: on.companyId,
      run: first.id,
      end: { kind: 'RESULT', result: again },
    }),
  )
  assert.equal(repeated, null, 'the run is closed already')
  assert.deepEqual(await written(), expected, 'the repeated result records nothing')
  assert.equal(linesOf(on, 'TREATMENT_RUN_CLOSED').length, 1)

  await on.copyEnded(['sankhya_parceiros'])
  const [, second] = await on.treatRuns()
  assert.deepEqual(second?.select, BOTH, 'the copied table, and the held one')
  on.leaves(
    second?.id ?? '',
    treatResult(second?.id ?? '', [held, built('tratado__sankhya_parceiros', 5)]),
  )
  await closedRun(on, second?.id ?? '')
  await on.hub.treatment.idle()

  const answer = await on.treatNow()
  assert.equal(answer.statusCode, 202, answer.body)
  const [, , third] = await on.treatRuns()
  assert.deepEqual([third?.cause, third?.select], ['NOW', BOTH])
})

test('os testes gravados: o resultado grava os testes do modelo construído e do retido, e nada nos outros; o que já estava gravado fica como estava', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed('select nunota from tratado.sankhya_notas')
  await on.approved(venda.id, venda.version)
  await on.copyEnded()
  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  const passed = [{ id: 'chave_unica', outcome: 'PASS' }]
  const failed = [
    { id: 'chave_unica', outcome: 'PASS' },
    { id: 'parceiro_existe', outcome: 'FAIL', failures: 2 },
  ]
  const models = [
    { name: 'tratado__sankhya_notas', status: 'BUILT', rows: 3, tests: passed },
    { name: 'tratado__sankhya_parceiros', status: 'HELD', tests: failed },
    { name: 'negocio__venda', status: 'SKIPPED' },
  ]
  on.leaves(run.id, treatResult(run.id, models))
  await consuming(t, on)
  await closedRun(on, run.id)
  await on.hub.treatment.idle()
  assert.deepEqual(
    await on.rows(`select name, status, tests from treatment.model_run order by name`),
    [
      { name: 'negocio__venda', status: 'SKIPPED', tests: null },
      { name: 'tratado__sankhya_notas', status: 'BUILT', tests: passed },
      { name: 'tratado__sankhya_parceiros', status: 'HELD', tests: failed },
    ],
  )
})
