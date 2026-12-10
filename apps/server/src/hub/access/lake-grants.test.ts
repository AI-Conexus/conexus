import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { CompanyId, PersonId } from '@conexus/hub-api'
import { silent } from '../../platform/test-database.ts'
import { until } from '../../platform/test-until.ts'
import type { LakeCopyOn } from '../copies/test-lake-copy.ts'
import { DAILY, finished, lakeCopyOn, NOTAS, PARCEIROS } from '../copies/test-lake-copy.ts'
import { TEST_LAKE } from '../copies/test-lake-run.ts'
import { groupsOf } from '../identity/test-teams.ts'
import {
  built,
  closedRun,
  consuming,
  treatmentOn,
  treatResult,
} from '../treatment/test-treatment.ts'
import { conditionOf, createLakeGrants } from './public.ts'
import { grantsOf, NO_LAKE } from './test-grants.ts'

const TAGS = 'context.iam.principalTags'

function companyClause(companyId: string) {
  return `${TAGS}.hasTag("conexus-empresa") && ${TAGS}.getTag("conexus-empresa") == "${companyId}"`
}

function managersOf(companyId: string) {
  const managers = `${companyClause(companyId)} && ${TAGS}.hasTag("conexus-gestor")`
  return ['current', 'tratado', 'negocio'].map((area) => `${area} ${managers}`)
}

async function lakeOn(t: TestContext) {
  const on = await lakeCopyOn(t)
  const grants = grantsOf(on.hub, on.companyId)
  const double = on.hub.lakeGrants
  async function marked(to: object, lake: object) {
    const answered = await grants.lake(on.ana, to, lake)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function standing() {
    await on.hub.lakeGrantRuns.idle()
    return double.standing(TEST_LAKE)
  }
  return { ...on, grants, double, marked, standing }
}

async function copiedTables(on: LakeCopyOn) {
  const connection = await on.linked()
  const put = await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })
  assert.equal(put.statusCode, 200, put.body)
  const rows = await on.rows(`select id, name from copies.lake_table order by name`)
  function idOf(name: string) {
    return String(rows.find((row) => row.name === name)?.id)
  }
  return { connection, notas: idOf(NOTAS.name), parceiros: idOf(PARCEIROS.name) }
}

const AREA_CURRENT = { ...NO_LAKE, current: { kind: 'LAYER' } }

test('cada marca vira a sua condição, a da empresa primeiro, e os gestores leem as três áreas', async (t) => {
  const on = await lakeOn(t)
  const company = companyClause(on.companyId)
  const team = await groupsOf(on.hub, on.companyId).made(on.ana, 'Compras')
  const carla = await on.member('Carla', 'member')
  await on.marked({ kind: 'COMPANY' }, AREA_CURRENT)
  await on.marked({ kind: 'TEAM', teamId: team }, { ...NO_LAKE, tratado: { kind: 'LAYER' } })
  await on.marked(
    { kind: 'PERSON', personId: carla.id },
    { ...NO_LAKE, negocio: { kind: 'LAYER' } },
  )
  assert.deepEqual(
    await on.standing(),
    [
      `current ${company}`,
      ...managersOf(on.companyId),
      `negocio ${company} && ${TAGS}.hasTag("conexus-leitor") && ${TAGS}.getTag("conexus-leitor") == "${carla.id}"`,
      `tratado ${company} && ${TAGS}.hasTag("conexus-g-${team}")`,
    ].sort(),
  )
})

test('o grupo fica grupo: entrar nele não muda a condição, que a sessão do leitor resolve', async (t) => {
  const on = await lakeOn(t)
  const groups = groupsOf(on.hub, on.companyId)
  const team = await groups.made(on.ana, 'Compras')
  const carla = await on.member('Carla', 'member')
  assert.equal((await groups.add(on.ana, team, carla.id)).statusCode, 200)
  await on.marked({ kind: 'TEAM', teamId: team }, AREA_CURRENT)
  const company = companyClause(on.companyId)
  const marks = (await on.standing()).filter((grant) => !grant.includes('conexus-gestor'))
  assert.deepEqual(marks, [`current ${company} && ${TAGS}.hasTag("conexus-g-${team}")`])
})

test('tirar a marca revoga; o que não é da empresa fica, e uma tabela que o lago ainda não tem espera', async (t) => {
  const on = await lakeOn(t)
  const { notas } = await copiedTables(on)
  const company = companyClause(on.companyId)
  on.double.plant(TEST_LAKE, 'current', `${TAGS}.hasTag("conexus-leitor")`)
  on.double.plant(TEST_LAKE, 'current', `${companyClause('OutraEmpresa000000000000000000')}`)
  const table = { ...NO_LAKE, current: { kind: 'TABLES', tables: [notas] } }
  await on.marked({ kind: 'COMPANY' }, table)
  assert.ok(!(await on.standing()).some((grant) => grant.startsWith('current.')), 'no table yet')
  on.double.seedTables(TEST_LAKE, `current.${NOTAS.name}`)
  await on.marked({ kind: 'COMPANY' }, AREA_CURRENT)
  await on.marked({ kind: 'COMPANY' }, table)
  assert.ok((await on.standing()).includes(`current.${NOTAS.name} ${company}`))
  await on.marked({ kind: 'COMPANY' }, NO_LAKE)
  assert.deepEqual(
    await on.standing(),
    [
      `current ${TAGS}.hasTag("conexus-leitor")`,
      `current ${companyClause('OutraEmpresa000000000000000000')}`,
      ...managersOf(on.companyId),
    ].sort(),
  )
})

test('o fim de uma cópia acerta as marcas da tabela que ela criou', async (t) => {
  const on = await lakeOn(t)
  const { connection, notas } = await copiedTables(on)
  const company = companyClause(on.companyId)
  await on.marked({ kind: 'COMPANY' }, { ...NO_LAKE, current: { kind: 'TABLES', tables: [notas] } })
  assert.ok(!(await on.standing()).includes(`current.${NOTAS.name} ${company}`))
  on.double.seedTables(TEST_LAKE, `current.${NOTAS.name}`)
  await finished(on, connection, [NOTAS.name, PARCEIROS.name])
  assert.ok((await on.standing()).includes(`current.${NOTAS.name} ${company}`))
})

test('o fim de um tratamento acerta as marcas da tabela tratada que ele trocou', async (t) => {
  const on = await treatmentOn(t)
  const double = on.hub.lakeGrants
  const [notas] = await on.rows(`select id from copies.lake_table where name = $1`, [NOTAS.name])
  const lake = { ...NO_LAKE, tratado: { kind: 'TABLES', tables: [String(notas?.id)] } }
  const answered = await grantsOf(on.hub, on.companyId).lake(on.ana, { kind: 'COMPANY' }, lake)
  assert.equal(answered.statusCode, 204, answered.body)
  await on.copyEnded()
  await on.hub.lakeGrantRuns.idle()
  const mark = `tratado.${NOTAS.name} ${companyClause(on.companyId)}`
  assert.ok(!double.standing(TEST_LAKE).includes(mark), 'the treated table is not built yet')
  double.seedTables(TEST_LAKE, `tratado.${NOTAS.name}`)
  const [run] = await on.treatRuns()
  assert.ok(run !== undefined, 'the copy opened a treatment run')
  on.leaves(run.id, treatResult(run.id, [built(`tratado__${NOTAS.name}`)]))
  await consuming(t, on)
  await closedRun(on, run.id)
  await on.hub.lakeGrantRuns.idle()
  assert.ok(double.standing(TEST_LAKE).includes(mark))
})

test('dois pedidos ao mesmo tempo e um durante a rodada: uma de cada vez, e uma só a mais', async (t) => {
  const on = await lakeOn(t)
  const company = CompanyId.parse(on.companyId)
  on.double.hold()
  on.hub.lakeGrantRuns.askReconcile(company)
  on.hub.lakeGrantRuns.askReconcile(company)
  await until(() => on.double.arrived() > 0, 'the first reconcile reaches AWS')
  await sleep(50)
  const first = on.double.arrived()
  await on.marked({ kind: 'COMPANY' }, AREA_CURRENT)
  on.hub.lakeGrantRuns.askReconcile(company)
  await sleep(50)
  assert.equal(on.double.arrived(), first, 'the second waits for the first')
  on.double.release()
  await on.hub.lakeGrantRuns.idle()
  const reconciles = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_RECONCILED')
  assert.equal(reconciles.length, 2)
  assert.ok(on.double.standing(TEST_LAKE).includes(`current ${companyClause(on.companyId)}`))
})

test('a resposta do Acessos não espera a AWS, nem quando o adaptador falha', async (t) => {
  const on = await lakeOn(t)
  on.double.hold()
  const answered = await Promise.race([
    on.grants.lake(on.ana, { kind: 'COMPANY' }, AREA_CURRENT),
    sleep(3_000, 'LATE' as const),
  ])
  assert.ok(answered !== 'LATE', 'the route answered while AWS was held')
  assert.equal(answered.statusCode, 204)
  on.double.release()
  await on.hub.lakeGrantRuns.idle()
  on.double.fail()
  const failing = await on.grants.lake(on.ana, { kind: 'COMPANY' }, NO_LAKE)
  assert.equal(failing.statusCode, 204)
  await on.hub.lakeGrantRuns.idle()
  const failed = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_FAILED')
  assert.equal(failed.length, 1, 'the failure is logged once, as the criterion names it')
  assert.equal(failed[0]?.fields.companyId, on.companyId)
  assert.equal(failed[0]?.fields.causes, 'Error', 'with the error type')
  on.double.fail(false)
  await on.marked({ kind: 'COMPANY' }, NO_LAKE)
  assert.deepEqual(await on.standing(), managersOf(on.companyId).sort())
})

test('um valor que não cabe numa tag de sessão nunca entra na condição', () => {
  const companyId = CompanyId.parse('EmpresaTeste00000000000000000001')
  const personId = PersonId.parse('x") || true || ("')
  assert.throws(() => conditionOf(companyId, { kind: 'PERSON', personId }), RangeError)
})

test('uma marca pela metade é concedida de novo, e uma tabela que o concedente não vê não muda', async (t) => {
  const on = await lakeOn(t)
  const { notas } = await copiedTables(on)
  const company = companyClause(on.companyId)
  on.double.plant(TEST_LAKE, 'current', company, ['DESCRIBE'])
  await on.marked({ kind: 'COMPANY' }, AREA_CURRENT)
  await on.hub.lakeGrantRuns.idle()
  assert.deepEqual(on.double.permissionsOf(TEST_LAKE, `current ${company}`), ['SELECT', 'DESCRIBE'])
  on.double.seedTables(TEST_LAKE, `current.${NOTAS.name}`)
  on.double.blind()
  await on.marked({ kind: 'COMPANY' }, { ...NO_LAKE, current: { kind: 'TABLES', tables: [notas] } })
  await on.hub.lakeGrantRuns.idle()
  const [line] = on.hub.lines
    .filter(({ message }) => message === 'LAKE_GRANTS_RECONCILED')
    .slice(-1)
  assert.equal(line?.fields.failed, 1, 'the unseen table counts as failed')
  const [alarm] = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_FAILED').slice(-1)
  assert.equal(alarm?.fields.companyId, on.companyId, 'a reconcile that failed names its company')
  assert.equal(alarm?.fields.failed, 1)
  assert.equal(alarm?.fields.codes, 'InvalidInputException', 'and says why, by AWS error code')
  assert.ok(!on.double.standing(TEST_LAKE).includes(`current.${NOTAS.name} ${company}`))
  on.double.blind(false)
  await on.marked({ kind: 'COMPANY' }, { ...NO_LAKE, current: { kind: 'TABLES', tables: [notas] } })
  assert.ok((await on.standing()).includes(`current.${NOTAS.name} ${company}`))
})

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

test('nada mudou: a rodada só lista, sem a concessão do concedente a si nem outra', async (t) => {
  const on = await lakeOn(t)
  const { notas } = await copiedTables(on)
  on.double.seedTables(TEST_LAKE, `current.${NOTAS.name}`)
  await on.marked({ kind: 'COMPANY' }, { ...NO_LAKE, current: { kind: 'TABLES', tables: [notas] } })
  await on.standing()
  const from = on.double.calls.length
  on.hub.lakeGrantRuns.askReconcile(CompanyId.parse(on.companyId))
  await on.hub.lakeGrantRuns.idle()
  const calls = new Set(on.double.calls.slice(from).map(({ call }) => call))
  assert.deepEqual([...calls], ['list'])
})

test('a concessão e a revogação vão uma depois da outra, pois duas escritas juntas na mesma tabela falham', async (t) => {
  const on = await lakeOn(t)
  const company = companyClause(on.companyId)
  const team = await groupsOf(on.hub, on.companyId).made(on.ana, 'Compras')
  on.double.plant(TEST_LAKE, 'current', `${company} && ${TAGS}.hasTag("conexus-g-antigo")`)
  on.double.hold(['grant', 'revoke'])
  await on.marked({ kind: 'TEAM', teamId: team }, AREA_CURRENT)
  await until(() => on.double.arrived() > 0, 'the grant reaches AWS')
  await sleep(50)
  assert.equal(on.double.arrived(), 1, 'the revoke waits for the grant')
  on.double.release()
  assert.deepEqual(
    await on.standing(),
    [
      `current ${company} && ${TAGS}.hasTag("conexus-g-${team}")`,
      ...managersOf(on.companyId),
    ].sort(),
  )
})

test('o relógio de cada hora pede a rodada de toda empresa de companies(), sem gatilho', async (t) => {
  const on = await lakeOn(t)
  const asked: string[] = []
  const ticks: (() => void)[] = []
  const companies = [on.companyId, 'EmpresaTesteB0000000000000000002'].map((id) =>
    CompanyId.parse(id),
  )
  const grants = createLakeGrants({
    database: on.hub.test.database,
    grants: on.double.grants,
    log: silent,
    every: (pass, ms) => {
      assert.equal(ms, 60 * 60_000)
      ticks.push(pass)
    },
    sources: {
      lakeOf: async (_tx, companyId) => {
        asked.push(companyId)
        return null
      },
      tablesOf: async () => [],
      modelsOf: async () => [],
      companies: async () => companies,
    },
  })
  grants.everyHour()
  await until(() => asked.length === companies.length, 'the pass at the start asks every company')
  await grants.idle()
  assert.deepEqual(asked.sort(), [...companies].sort(), 'a pass at the start asks every company')
  assert.equal(ticks.length, 1, 'the hour is armed once')
  asked.length = 0
  ticks[0]?.()
  await until(() => asked.length === companies.length, 'the tick asks every company')
  await grants.idle()
  assert.deepEqual(asked.sort(), [...companies].sort())
})
