// Defect: an edit ships that nobody proved refuses a write over another person's change.
import { test } from 'node:test'
import type * as api from '@conexus/hub-api'
import type { DataGrantTarget, Member } from '@conexus/hub-api'
import type { EditCase } from '../../platform/test-edit.ts'
import { editRaces } from '../../platform/test-edit.ts'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { appCalls } from '../connectors/test-app-calls.ts'
import { counts, EXCLUIDAS, finished, lakeCopyOn, NOTAS } from '../copies/test-lake-copy.ts'
import { accessBody, appCompany } from '../projects/test-app-company.ts'
import { call } from './test-hub.ts'
import { world } from './test-members.ts'

type Api = typeof api
/** Every edit the contract declares: one without a case here does not compile. */
type EditId = {
  [Name in keyof Api]: Api[Name] extends { id: infer Id; write: { kind: 'edit' } } ? Id : never
}[keyof Api]

const setLakeCopy: EditCase = async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const first = await on.put(connection, { tables: [NOTAS], interval: '24h', startDate: null })
  on.viewOf(first)
  // Closed, so the answer's view reads no open round's progress from AWS.
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])
  return {
    test: on.hub.test,
    hold: 'lock table copies.lake_copy in access exclusive mode',
    read: async () => on.viewOf(await on.get(connection)).saved,
    save: (body) => on.send(connection, body),
    changes: [{ interval: '1h' }, { interval: '6h' }],
    count: async () => ({ ...(await counts(on)), aws: on.aws.calls().length }),
  }
}

/** Settings > Acessos on what Carla may use, as `screen` reads it from the list. */
async function grantsToCarla(t: Parameters<EditCase>[0]) {
  const on = await appCalls(t)
  const connectionId = await on.connect('Matriz')
  const to = { kind: 'PERSON', personId: on.carla.id }
  const base = `/api/companies/${on.companyId}/data-grants`
  const list = grantsOf(on.hub, on.companyId).list
  async function carlas() {
    const targets: DataGrantTarget[] = Object((await list(on.ana)).json()).targets
    return targets.find((each) => each.to.kind === 'PERSON')
  }
  return {
    ...on,
    connectionId,
    carlas,
    put: (method: 'PUT' | 'PATCH', what: string, body: object) =>
      call(on.hub, on.ana, method, `${base}/${what}`, { to, ...body }),
    hold: 'lock table access.data_grant in access exclusive mode',
    count: () =>
      on.hub.test.asOwner(
        `select (select count(*) from access.data_grant) as rows,
          (select count(*) from audit.admin_entry where kind = 'DATA_GRANT_SET') as lines`,
      ),
  }
}

const setConnectionAccess: EditCase = async (t) => {
  const on = await grantsToCarla(t)
  return {
    test: on.hub.test,
    hold: on.hold,
    read: async () => ({
      access: (await on.carlas())?.connections[0]?.access ?? { kind: 'NONE' },
    }),
    save: (body) => on.put('PUT', 'connection', { connectionId: on.connectionId, ...body }),
    changes: [{ access: { kind: 'READ' } }, { access: { kind: 'WRITE' } }],
    count: on.count,
  }
}

const setLakeAccess: EditCase = async (t) => {
  const on = await grantsToCarla(t)
  return {
    test: on.hub.test,
    hold: on.hold,
    read: async () => (await on.carlas())?.lake ?? NO_LAKE,
    save: (body) => on.put('PATCH', 'lake', { place: { kind: 'LAKE' }, ...body }),
    changes: [
      { bronze: { kind: 'LAYER' } },
      { bronze: { kind: 'FOLDERS', folders: ['vendas'], tables: [] } },
    ],
    count: on.count,
  }
}

const changeAppAccess: EditCase = async (t) => {
  const c = await appCompany(t)
  const url = `${c.access}/${c.bruno.id}`
  return {
    test: c.hub.test,
    hold: 'lock table projects.app_access in access exclusive mode',
    read: async () => {
      const people: { personId: string; role: string; everyRole: boolean }[] = Object(
        (await call(c.hub, c.ana, 'GET', c.access)).json(),
      ).people
      const row = people.find((each) => each.personId === c.bruno.id)
      return { access: row ? { role: row.role, everyRole: row.everyRole } : null }
    },
    save: (body) => call(c.hub, c.ana, 'PUT', url, body),
    changes: [accessBody('vendedor').set, accessBody('gerente').set],
    count: () =>
      c.hub.test.asOwner(
        `select (select count(*) from projects.app_access) as rows,
          (select count(*) from audit.admin_entry where kind = 'APP_ACCESS_CHANGED') as lines`,
      ),
  }
}

const changeMemberRole: EditCase = async (t) => {
  const w = await world(t)
  const { ana, davi } = w.people
  return {
    test: w.hub.test,
    hold: 'lock table auth.member in access exclusive mode',
    read: async () => {
      const members: Member[] = Object(
        (await call(w.hub, ana, 'GET', `${w.base}/members`)).json(),
      ).members
      return { role: members.find((each) => each.personId === davi.id)?.role }
    },
    save: (body) => call(w.hub, ana, 'PUT', `${w.base}/members/${davi.id}`, body),
    changes: [{ role: 'admin' }, { role: 'developer' }],
    count: () =>
      w.hub.test.asOwner(
        `select (select string_agg(role, ',' order by user_id) from auth.member) as roles,
          (select count(*) from audit.admin_entry where kind = 'MEMBER_ROLE_CHANGED') as lines`,
      ),
  }
}

const CASES = {
  setLakeCopy,
  setConnectionAccess,
  setLakeAccess,
  changeAppAccess,
  changeMemberRole,
} satisfies Record<EditId, EditCase>
// @ts-expect-error: an edit left without its case.
export const WITHOUT_A_CASE = {} satisfies Record<EditId, EditCase>

for (const [id, editCase] of Object.entries(CASES)) {
  test(`${id}: de duas gravações da mesma leitura soltas juntas, uma vale e a outra é recusada`, (t) =>
    editRaces(t, editCase))
}
