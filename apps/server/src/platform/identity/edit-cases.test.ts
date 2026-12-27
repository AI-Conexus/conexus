// Defect: an edit ships that nobody proved refuses a write over another person's change.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type * as api from '@conexus/contracts'
import type { DataGrantTarget, Member, ModelAccount, Provider } from '@conexus/contracts'
import type { EditCase } from '../../infra/edit/test-edit.ts'
import { editRaces } from '../../infra/edit/test-edit.ts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { appCalls } from '../../modules/connectors/test-app-calls.ts'
import {
  counts,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
} from '../../modules/lakehouse/ingestion/test-lake-copy.ts'
import { accessBody, appCompany } from '../../modules/projects/test-app-company.ts'
import { ANA, BRUNO, CARLA, call, hubWithMail, personOn, post } from '../../testing/test-hub.ts'
import { memberOn, plantCompany } from './test-library.ts'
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

const DAVI = { name: 'Davi Souza', email: 'davi@example.test' }

/** Bruno owns a company with one Anthropic account; Carla and Davi are members; Ana operates. */
async function modelAccountsOn(t: Parameters<EditCase>[0]) {
  const hub = await hubWithMail(t)
  const operator = await personOn(hub, ANA)
  const owner = await personOn(hub, BRUNO)
  const companyId = await plantCompany(hub.test, owner.id)
  const carla = await memberOn(hub, companyId, CARLA, 'member')
  const davi = await memberOn(hub, companyId, DAVI, 'member')
  const base = `/api/companies/${companyId}`
  const accounts = `${base}/model-accounts`
  async function link(label: string) {
    const answer = await post(hub, owner, accounts, {
      owner: 'company',
      provider: 'anthropic',
      label,
      key: 'sk-edit-key-for-tests-0001',
    })
    assert.equal(answer.statusCode, 201, answer.body)
    return String(Object(answer.json()).account.id)
  }
  const account = await link('A')
  /** The company's accounts in the order of the queue. */
  async function listed(): Promise<ModelAccount[]> {
    return Object((await call(hub, owner, 'GET', accounts)).json()).company
  }
  async function read(): Promise<ModelAccount> {
    const found = (await listed()).find(({ id }) => id === account)
    assert.ok(found !== undefined)
    return found
  }
  return {
    hub,
    operator,
    owner,
    carla,
    davi,
    companyId,
    base,
    accounts,
    account,
    link,
    listed,
    read,
  }
}

const changeModelAccount: EditCase = async (t) => {
  const on = await modelAccountsOn(t)
  const url = `${on.accounts}/${on.account}`
  return {
    test: on.hub.test,
    hold: 'lock table builder.model_account in access exclusive mode',
    read: async () => {
      const { label, state } = await on.read()
      return { label, state }
    },
    save: (body) => call(on.hub, on.owner, 'PATCH', url, body),
    changes: [{ label: 'Um' }, { label: 'Dois' }],
    count: () =>
      on.hub.test.asOwner(`select xmin::text, label, state from builder.model_account order by id`),
  }
}

const assignModelAccount: EditCase = async (t) => {
  const on = await modelAccountsOn(t)
  const url = `${on.accounts}/${on.account}/assignees`
  return {
    test: on.hub.test,
    hold: 'lock table builder.model_account_assignee in access exclusive mode',
    read: async () => ({ personIds: (await on.read()).assignees }),
    save: (body) => call(on.hub, on.owner, 'PUT', url, body),
    changes: [{ personIds: [on.carla.id] }, { personIds: [on.davi.id] }],
    count: () =>
      on.hub.test.asOwner(
        `select xmin::text, person_id from builder.model_account_assignee order by person_id`,
      ),
  }
}

const orderModelAccounts: EditCase = async (t) => {
  const on = await modelAccountsOn(t)
  const [b, c] = [await on.link('B'), await on.link('C')]
  const url = `${on.base}/model-account-orders/company/anthropic`
  return {
    test: on.hub.test,
    hold: 'lock table builder.model_account in access exclusive mode',
    read: async () => ({ ids: (await on.listed()).map(({ id }) => id) }),
    save: (body) => call(on.hub, on.owner, 'PUT', url, body),
    changes: [{ ids: [b, on.account, c] }, { ids: [c, b, on.account] }],
    count: () =>
      on.hub.test.asOwner(`select xmin::text, position from builder.model_account order by id`),
  }
}

const setModelFallback: EditCase = async (t) => {
  const on = await modelAccountsOn(t)
  const url = `${on.base}/model-fallback`
  const providers: Provider[] = Object(
    (await call(on.hub, on.owner, 'GET', '/api/model-providers')).json(),
  ).providers
  const models = providers.find(({ id }) => id === 'anthropic')?.models.map(({ id }) => id)
  const [first, second] = models ?? []
  assert.ok(first !== undefined && second !== undefined)
  return {
    test: on.hub.test,
    hold: 'lock table builder.company_model_fallback in access exclusive mode',
    read: async () => ({
      fallback: Object((await call(on.hub, on.owner, 'GET', on.accounts)).json()).fallback,
    }),
    save: (body) => call(on.hub, on.owner, 'PUT', url, body),
    changes: [
      { fallback: { enabled: true, chain: [first] } },
      { fallback: { enabled: false, chain: [second] } },
    ],
    count: () =>
      on.hub.test.asOwner(`select xmin::text, enabled, chain from builder.company_model_fallback`),
  }
}

const setAccountKinds: EditCase = async (t) => {
  const on = await modelAccountsOn(t)
  const url = `/api/clients/${on.companyId}/account-kinds`
  // Two operators: the admission already queues one person's two writes, so one alone would pass
  // with no lock on the kinds.
  const other = await personOn(on.hub, {
    name: 'Eva Rocha',
    email: 'eva@example.test',
    role: 'admin',
  })
  const operators = [on.operator, other] as const
  let saves = 0
  return {
    test: on.hub.test,
    hold: 'lock table builder.company_account_kind in access exclusive mode',
    read: async () => Object((await call(on.hub, on.operator, 'GET', url)).json()),
    save: (body) => call(on.hub, operators[saves++ % 2 === 0 ? 0 : 1], 'PUT', url, body),
    changes: [{ kinds: ['claude_subscription'] }, { kinds: ['openai_codex'] }],
    count: () =>
      on.hub.test.asOwner(
        `select xmin::text, kind from builder.company_account_kind order by kind`,
      ),
  }
}

const CASES = {
  setLakeCopy,
  setConnectionAccess,
  setLakeAccess,
  changeAppAccess,
  changeMemberRole,
  changeModelAccount,
  assignModelAccount,
  orderModelAccounts,
  setModelFallback,
  setAccountKinds,
} satisfies Record<EditId, EditCase>
// @ts-expect-error: an edit left without its case.
export const WITHOUT_A_CASE = {} satisfies Record<EditId, EditCase>

for (const [id, editCase] of Object.entries(CASES)) {
  test(`${id}: de duas gravações da mesma leitura soltas juntas, uma vale e a outra é recusada`, (t) =>
    editRaces(t, editCase))
}
