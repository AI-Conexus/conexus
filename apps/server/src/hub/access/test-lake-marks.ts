import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { LakeCopyOn } from '../copies/test-lake-copy.ts'
import { DAILY, lakeCopyOn, NOTAS, PARCEIROS } from '../copies/test-lake-copy.ts'
import { TEST_LAKE } from '../copies/test-lake-run.ts'
import { grantsOf } from './test-grants.ts'

export const TAGS = 'context.iam.principalTags'

export function companyClause(companyId: string) {
  return `${TAGS}.hasTag("conexus-empresa") && ${TAGS}.getTag("conexus-empresa") == "${companyId}"`
}

export function managersOf(companyId: string) {
  const managers = `${companyClause(companyId)} && ${TAGS}.hasTag("conexus-gestor")`
  return ['current', 'tratado', 'negocio'].map((area) => `${area} ${managers}`)
}

export async function lakeOn(t: TestContext) {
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

export async function copiedTables(on: LakeCopyOn) {
  const connection = await on.linked()
  const put = await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })
  assert.equal(put.statusCode, 200, put.body)
  const rows = await on.rows(`select id, name from copies.lake_table order by name`)
  function idOf(name: string) {
    return String(rows.find((row) => row.name === name)?.id)
  }
  return { connection, notas: idOf(NOTAS.name), parceiros: idOf(PARCEIROS.name) }
}
