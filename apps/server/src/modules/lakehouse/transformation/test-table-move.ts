import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { LakeTableName } from '@conexus/contracts'
import { groupsOf } from '../../../platform/identity/test-teams.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { call, post } from '../../../testing/test-hub.ts'
import { grantsOf, NO_LAKE } from '../../access/test-grants.ts'
import { treatmentOn } from './test-treatment.ts'

/** Who reads what, and what a move would change in it. */
function readingOn(on: Awaited<ReturnType<typeof treatmentOn>>, layer: (name: string) => string) {
  async function grant(to: object, lake: object) {
    const answered = await grantsOf(on.hub, on.companyId).lake(on.ana, to, { ...NO_LAKE, ...lake })
    assert.equal(answered.statusCode, 204, answered.body)
  }
  function mark(who: Person, lake: object) {
    return grant({ kind: 'PERSON', personId: who.id }, lake)
  }
  async function group(name: string, ...people: readonly Person[]) {
    const groups = groupsOf(on.hub, on.companyId)
    const teamId = await groups.made(on.ana, name)
    for (const person of people) await groups.add(on.ana, teamId, person.id)
    return teamId
  }
  function reach(area: string, table: string, into: string | null, who: Person = on.ana) {
    const query = into === null ? '' : `?folder=${into}`
    return call(on.hub, who, 'GET', `${layer(area)}/tables/${table}/move-reach${query}`)
  }
  return { grant, mark, group, reach }
}

/** The names a move changes: the Hub's, the lake's and the identity behind one. */
function namesOn(on: Awaited<ReturnType<typeof treatmentOn>>) {
  /** The identity of the table a screen shows under that name. */
  async function idOf(area: string, table: string) {
    const sources = {
      silver: `select id from copies.lake_table where coalesce(silver_name, name) = $1`,
      gold: `select id from treatment.model where name = $1`,
    }
    const [row] = await on.rows(area === 'gold' ? sources.gold : sources.silver, [table])
    return row === undefined ? randomUUID() : String(row.id)
  }
  /** The name the Hub gives the Silver table of the source's notes, moved or not. */
  async function silverNow() {
    const [row] = await on.rows(
      `select coalesce(silver_name, name) as name from copies.lake_table where source_table = 'TGFCAB'`,
    )
    return LakeTableName.parse(row?.name)
  }
  function silverInLake() {
    return on.aws
      .tables()
      .filter((table) => table.startsWith('silver/'))
      .sort()
  }
  return { idOf, silverNow, silverInLake }
}

export async function moveOn(t: TestContext, options: Parameters<typeof treatmentOn>[1] = {}) {
  const on = await treatmentOn(t, options)
  const names = namesOn(on)
  const { idOf } = names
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
  /** The move a screen opened now sends: it names the table it shows, or `seen` for an older one. */
  async function move(
    area: string,
    table: string,
    into: string | null,
    who: Person = on.ana,
    seen?: string,
  ) {
    const tableId = seen ?? (await idOf(area, table))
    return post(on.hub, who, `${layer(area)}/tables/${table}/move`, { folder: into, tableId })
  }
  async function moved(area: string, table: string, into: string | null) {
    const answered = await move(area, table, into)
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }
  function movedTo(area: string, table: string, who: Person = on.ana) {
    return call(on.hub, who, 'GET', `${layer(area)}/tables/${table}/moved-to`)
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
  return {
    ...names,
    ...on,
    folder,
    folders,
    readers,
    move,
    moved,
    movedTo,
    ...readingOn(on, layer),
    silverId,
    record,
    renames,
  }
}
