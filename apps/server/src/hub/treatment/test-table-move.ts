import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { NO_LAKE } from '../access/test-grants.ts'
import type { Person } from '../identity/test-hub.ts'
import { call, post } from '../identity/test-hub.ts'
import { treatmentOn } from './test-treatment.ts'

export async function moveOn(t: TestContext, options: Parameters<typeof treatmentOn>[1] = {}) {
  const on = await treatmentOn(t, options)
  const company = `/api/companies/${on.companyId}`
  function layer(name: string) {
    return `${company}/lake-layers/${name}`
  }
  async function folder(area: string, path: string) {
    const answered = await post(on.hub, on.ana, `${layer(area)}/folders`, { path })
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function folders(area: string, who: Person = on.ana) {
    const answered = await call(on.hub, who, 'GET', `${layer(area)}/folders`)
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }
  function readers(area: string, table: string, who: Person = on.ana) {
    return call(on.hub, who, 'GET', `${layer(area)}/tables/${table}/readers`)
  }
  function move(area: string, table: string, into: string | null, who: Person = on.ana) {
    return post(on.hub, who, `${layer(area)}/tables/${table}/move`, { folder: into })
  }
  async function moved(area: string, table: string, into: string | null) {
    const answered = await move(area, table, into)
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }
  function movedTo(area: string, table: string, who: Person = on.ana) {
    return call(on.hub, who, 'GET', `${layer(area)}/tables/${table}/moved-to`)
  }
  async function mark(who: Person, lake: object) {
    const to = { kind: 'PERSON', personId: who.id }
    const body = { to, lake: { ...NO_LAKE, ...lake } }
    const answered = await call(on.hub, on.ana, 'PUT', `${company}/data-grants/lake`, body)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function silverId() {
    const [row] = await on.rows(`select id from copies.lake_table where name = 'sankhya__notas'`)
    return String(row?.id)
  }
  /** What a move writes: each table's own `silver` name, and every version's text. */
  async function record() {
    return {
      silver: await on.rows(
        `select name, silver_name from copies.lake_table where silver_name is not null`,
      ),
      moved: await on.rows(
        `select layer, old_name from treatment.moved_table order by moved_at, old_name`,
      ),
      models: await on.rows(`select name from treatment.model order by name`),
      versions: await on.rows(`select sql from treatment.version order by model_id, number`),
    }
  }
  function renames() {
    return on.aws.calls().filter((called) => called === 'RenameTable').length
  }
  return { ...on, folder, folders, readers, move, moved, movedTo, mark, silverId, record, renames }
}
