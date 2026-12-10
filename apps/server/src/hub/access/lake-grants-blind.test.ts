import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId } from '@conexus/hub-api'
import { NOTAS } from '../copies/test-lake-copy.ts'
import { TEST_LAKE } from '../copies/test-lake-run.ts'
import { companyClause, copiedTables, lakeOn, managersOf, TAGS } from './test-lake-marks.ts'

async function reconciled(on: Awaited<ReturnType<typeof lakeOn>>) {
  on.hub.lakeGrantRuns.askReconcile(CompanyId.parse(on.companyId))
  await on.hub.lakeGrantRuns.idle()
  const line = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_RECONCILED').at(-1)
  const alarms = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_FAILED')
  return { line: line?.fields, alarm: alarms.at(-1)?.fields, alarms: alarms.length }
}

test('uma tabela que o concedente não vê, só com uma revogação a fazer, conta como falha', async (t) => {
  const on = await lakeOn(t)
  await copiedTables(on)
  const company = companyClause(on.companyId)
  on.double.seedTables(TEST_LAKE, `current.${NOTAS.name}`)
  on.double.plant(TEST_LAKE, `current.${NOTAS.name}`, company)
  on.double.blind()
  on.hub.lakeGrantRuns.askReconcile(CompanyId.parse(on.companyId))
  await on.hub.lakeGrantRuns.idle()
  const line = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_RECONCILED').at(-1)
  assert.deepEqual(
    { failed: line?.fields.failed, revoked: line?.fields.revoked },
    { failed: 1, revoked: 0 },
    'the revoke it could not see is a failure, never a success',
  )
  assert.equal(on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_FAILED').length, 1)
  assert.ok(on.double.standing(TEST_LAKE).includes(`current.${NOTAS.name} ${company}`))
  on.double.blind(false)
  on.hub.lakeGrantRuns.askReconcile(CompanyId.parse(on.companyId))
  assert.deepEqual(await on.standing(), managersOf(on.companyId).sort(), 'once seen, it is revoked')
})

test('uma tabela ainda oculta depois da concessão a si conta como falha e a marca fica', async (t) => {
  const on = await lakeOn(t)
  await copiedTables(on)
  const company = companyClause(on.companyId)
  on.double.seedTables(TEST_LAKE, `current.${NOTAS.name}`)
  on.double.plant(TEST_LAKE, `current.${NOTAS.name}`, company)
  on.double.unsighted()
  const { line, alarm } = await reconciled(on)
  assert.deepEqual({ failed: line?.failed, revoked: line?.revoked }, { failed: 1, revoked: 0 })
  assert.equal(alarm?.codes, 'HIDDEN', 'a table still hidden says so')
  assert.ok(on.double.standing(TEST_LAKE).includes(`current.${NOTAS.name} ${company}`))
})

test('uma revogação recusada pela AWS mostra o seu código no alarme', async (t) => {
  const on = await lakeOn(t)
  const company = companyClause(on.companyId)
  on.double.plant(TEST_LAKE, 'current', `${company} && ${TAGS}.hasTag("conexus-g-antigo")`)
  on.double.refuseRevokes('AccessDeniedException')
  const { line, alarm } = await reconciled(on)
  assert.equal(line?.failed, 1)
  assert.equal(line?.revoked, 0)
  assert.equal(alarm?.codes, 'AccessDeniedException')
  assert.ok(on.double.standing(TEST_LAKE).length > managersOf(on.companyId).length)
})

test('um lugar que a AWS não respondeu mostra NO_ANSWER no alarme, sem código da AWS', async (t) => {
  const on = await lakeOn(t)
  on.double.silent()
  const { line, alarm, alarms } = await reconciled(on)
  assert.equal(line?.failed, 3, 'each of the three areas counts')
  assert.equal(alarms, 1)
  assert.equal(alarm?.codes, 'NO_ANSWER')
})
