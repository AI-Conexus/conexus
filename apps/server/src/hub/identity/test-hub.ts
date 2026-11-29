import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { ATTEMPT_KEY_HEADER, CompanyId } from '@conexus/hub-api'
import { hashPassword } from 'better-auth/crypto'
import { createEdgeHub, createHub, subjectsOf } from '../../main.ts'
import type { LakeStacks } from '../../platform/aws.ts'
import type { Config } from '../../platform/config.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { closeListeners } from '../../platform/lifecycle.ts'
import { heldCompanyPostgres, testAppPorts } from '../../platform/test-app-ports.ts'
import { fakeAws } from '../../platform/test-aws.ts'
import { fakeCloudflare } from '../../platform/test-cloudflare.ts'
import type { TestDatabase } from '../../platform/test-database.ts'
import {
  createTestDatabase,
  silent,
  TEST_ORIGIN,
  testConfig,
  testWebRoot,
  WRITE_HEADERS,
} from '../../platform/test-database.ts'
import { mailServer, testMail } from '../../platform/test-mail.ts'
import { fakeNeon } from '../../platform/test-neon.ts'
import type { ConnectorTuning } from '../connectors/public.ts'
import { createStatus } from '../status/public.ts'
import { seededRoles } from './company-roles.ts'
import { TEST_ROLES, testIdentity } from './test-kit.ts'

export { Failure } from '../../platform/failure.ts'
export { TEST_KIT, TEST_ROLES, testIdentity } from './test-kit.ts'

export const PASSWORD = 'senha-certa-1'
export const SIGN_IN = '/api/auth/sign-in/email'
export const SESSION_READ = '/api/auth/get-session'
export const SIGN_OUT = '/api/auth/sign-out'
export const SESSION_COOKIE =
  /^__Host-conexus_session=([^;]+); Max-Age=1800; Path=\/; HttpOnly; Secure; SameSite=Lax$/
export const ANA_ACCOUNT = { id: 'person-ana', name: 'Ana Lima', email: 'ana@example.test' }
export const ANA = { name: 'Ana Lima', email: 'ana@example.test', role: 'admin' }
/** Ana as a person who owns a company, not the operator. */
export const ANA_OWNER = { name: ANA.name, email: ANA.email }
export const BRUNO = { name: 'Bruno Reis', email: 'bruno@example.test' }
export const CARLA = { name: 'Carla Dias', email: 'carla@example.test' }
export const INVITEE = 'davi@example.test'

type Change = (config: Config) => Config
/** `aws` puts the real AWS adapter in the Hub, in place of the AWS of memory; `outside`, ports in place of the doubles. */
type HubTuning = Pick<ConnectorTuning, 'now' | 'catalog'> & { aws?: LakeStacks; outside?: Outside }
type Outside = (config: Config, log: FailureLog) => Partial<Parameters<typeof subjectsOf>[0]>

/** A connector call's deadline in tests: a silent double is given up on quickly (criterion 11), and a Testar waiting on another's refresh still sees the double's refresh land. */
const TEST_CALL_DEADLINE_MS = 1_000

/** The budget of a send's prune in tests: a Cloudflare that answers late is given up on quickly. */
export const TEST_PRUNE_BUDGET_MS = 1_000

/** Production's shutdown deadline (`SHUTDOWN_DEADLINE_MS` in platform/lifecycle.ts). */
const CLOSE_DEADLINE_MS = 15_000

async function hubServing(
  t: TestContext,
  mailApiUrl?: string,
  log: FailureLog = silent,
  change?: Change,
  tuning: HubTuning = {},
) {
  // Registered before the database's own cleanup, so it runs first (node:test runs them in order):
  // the Hub's background work drains while the server closes, as at shutdown.
  // A turn parked on a card never drains, and production cuts the drain at its shutdown deadline,
  // so this close gets a deadline too: past it the database's cleanup still runs, and the last
  // hook fails the test (a hook that throws skips the hooks after it, and the file never exits).
  const closing = { hub: (): Promise<unknown> => Promise.resolve(), late: false }
  t.after(async () => {
    const late = setTimeout(CLOSE_DEADLINE_MS, 'late', { ref: false })
    closing.late = (await Promise.race([closing.hub(), late])) === 'late'
  })
  const test = await createTestDatabase(t)
  const config = (change ?? ((same) => same))(testConfig(test.runtimeUrl, mailApiUrl))
  const status = createStatus({ version: config.version, database: test.database })
  const neon = fakeNeon()
  const sendMail = testMail(config)
  const identity = testIdentity({ database: test.database, config, sendMail })
  const cloudflare = fakeCloudflare()
  const aws = { ...fakeAws(), ...(tuning.aws === undefined ? {} : { aws: tuning.aws }) }
  const postgres = heldCompanyPostgres(config)
  const ports = testAppPorts(config, { neon, cloudflare, postgres, aws })
  const subjects = subjectsOf({
    ...{ database: test.database, mastraPool: test.mastraPool, config, identity, sendMail },
    ...{ ...ports, log, ...tuning.outside?.(config, log) },
    tuning: { callDeadlineMs: TEST_CALL_DEADLINE_MS, now: tuning.now, catalog: tuning.catalog },
    pruneBudgetMs: TEST_PRUNE_BUDGET_MS,
    appDataDeadlineMs: TEST_CALL_DEADLINE_MS,
  })
  const { projects, apps, conversations } = subjects
  const app = await createHub(config, { status, identity, ...subjects, webRoot: testWebRoot(t) })
  await conversations.start()
  // Once, whichever comes first: a test that waits for the Hub's background work, or the test's end.
  let closed: Promise<void> | undefined
  function close() {
    closed ??= closeListeners([app], () => conversations.close())
    return closed
  }
  closing.hub = close
  const edge = await createEdgeHub(config, { apps, connectors: subjects.connectors })
  t.after(() => edge.close())
  t.after(() => {
    if (closing.late) throw new Error(`the Hub did not close within ${CLOSE_DEADLINE_MS} ms`)
  })
  return {
    app,
    edge,
    test,
    ...{ config, auth: identity.auth },
    // The companies' lakes in AWS are of memory too (card o-lago-da-empresa-nasce-e-some).
    ...{ neon, aws, cloudflare },
    postgres,
    projects,
    ...{ connectors: subjects.connectors, access: subjects.access, apps },
    ...{ lakeRuns: subjects.lakeRuns, lakeClock: subjects.lakeClock },
    ...{ identity: identity.ports, data: subjects.data, sendMail },
    ...{ notify: subjects.notifications.notify, treatment: subjects.treatment },
    mastra: conversations.mastra,
    settle: () => conversations.settle(),
    repair: apps.repair,
    readUnserved: subjects.modelAccounts.readUnserved,
    close,
  }
}

/** A Hub on a fresh test database; its mail goes nowhere. */
export function hubOn(t: TestContext) {
  return hubServing(t)
}

export type Hub = Awaited<ReturnType<typeof hubOn>>
export type MailHub = Hub & { mail: Awaited<ReturnType<typeof mailServer>> }

/**
 * A Hub logging into `lines`, fields and message; `change` sets its config apart from the test one,
 * `tuning.now` dates the connectors' writes and cursors, and `tuning.catalog` adds a connector of the test's own.
 */
export async function hubWithLog(t: TestContext, change?: Change, tuning?: HubTuning) {
  const lines: { fields: Record<string, unknown>; message: string }[] = []
  const errors: typeof lines = []
  const log = {
    info: (fields: Record<string, unknown>, message: string) => lines.push({ fields, message }),
    error: (fields: Record<string, unknown>, message: string) => {
      lines.push({ fields, message })
      errors.push({ fields, message })
    },
  }
  return { ...(await hubServing(t, undefined, log, change, tuning)), lines, errors }
}

/** A Hub whose mail goes to a fake of the provider. */
export async function hubWithMail(t: TestContext): Promise<MailHub> {
  const mail = await mailServer(t)
  return { ...(await hubServing(t, mail.url)), mail }
}

/** A Hub that holds Ana's account, which `signedIn` signs in. */
export async function hubWithAna(t: TestContext): Promise<Hub> {
  const hub = await hubOn(t)
  await hub.test.asOwner(`insert into auth.user (id, name, email) values ($1, $2, $3)`, [
    ANA_ACCOUNT.id,
    ANA_ACCOUNT.name,
    ANA_ACCOUNT.email,
  ])
  await hub.test.asOwner(
    `insert into auth.account (id, account_id, provider_id, user_id, password, updated_at)
      values ('account-ana', $1, 'credential', $1, $2, now())`,
    [ANA_ACCOUNT.id, await hashPassword(PASSWORD)],
  )
  return hub
}

export function signIn(hub: Hub, body: unknown, headers: Record<string, string> = {}) {
  return hub.app.inject({
    method: 'POST',
    url: SIGN_IN,
    headers: { ...WRITE_HEADERS, ...headers },
    payload: JSON.stringify(body),
  })
}

export async function signedIn(hub: Hub): Promise<string> {
  const response = await signIn(hub, { email: ANA_ACCOUNT.email, password: PASSWORD })
  assert.equal(response.statusCode, 200)
  return String(response.headers['set-cookie']).split(';')[0] ?? ''
}

/** The session read: the library answers `null` for nobody, else the person and the session. */
export function read(hub: Hub, cookie?: string) {
  return hub.app.inject({ method: 'GET', url: SESSION_READ, headers: cookie ? { cookie } : {} })
}

/** Who a session read answered, or `undefined` for nobody. */
export function signedAs(response: { json(): unknown }): string | undefined {
  const body = response.json()
  return body === null ? undefined : String(Object(Object(body).user).id)
}

export function signOut(hub: Hub, cookie: string, headers: Record<string, string> = {}) {
  return hub.app.inject({
    method: 'POST',
    url: SIGN_OUT,
    headers: { ...WRITE_HEADERS, cookie, ...headers },
    payload: '{}',
  })
}

export function problem(response: { json(): unknown }) {
  const { traceId, ...rest } = Object(response.json())
  assert.match(String(traceId), /^[0-9a-f-]{36}$/)
  return rest
}

export function refusal(code: string, status: number, title: string) {
  return { type: `urn:conexus:problem:${code}`, title, status, code }
}

export function id(): string {
  return randomBytes(16).toString('hex')
}

export type Who = { name: string; email: string; role?: string }

/** A person with a password, signed in from a random address: their id and session cookie. */
export async function personOn(hub: Hub, who: Who) {
  const personId = id()
  await hub.test.asOwner('insert into auth.user (id, name, email, role) values ($1, $2, $3, $4)', [
    personId,
    who.name,
    who.email,
    who.role ?? 'user',
  ])
  await hub.test.asOwner(
    `insert into auth.account (id, account_id, provider_id, user_id, password, updated_at)
      values ($1, $2, 'credential', $2, $3, now())`,
    [id(), personId, await hashPassword(PASSWORD)],
  )
  const response = await hub.app.inject({
    method: 'POST',
    url: SIGN_IN,
    headers: {
      origin: TEST_ORIGIN,
      'content-type': 'application/json',
      'cf-connecting-ip': `198.51.100.${Math.floor(Math.random() * 250) + 1}`,
    },
    payload: JSON.stringify({ email: who.email, password: PASSWORD }),
  })
  assert.equal(response.statusCode, 200)
  return { id: personId, cookie: String(response.headers['set-cookie']).split(';')[0] ?? '' }
}

export type Person = Awaited<ReturnType<typeof personOn>>

export function post(
  hub: Hub,
  person: Person,
  url: string,
  body: unknown,
  key: string = randomUUID(),
  more: Record<string, string> = {},
) {
  return hub.app.inject({
    method: 'POST',
    url,
    headers: {
      ...more,
      origin: TEST_ORIGIN,
      'content-type': 'application/json',
      [ATTEMPT_KEY_HEADER]: key,
      cookie: person.cookie,
    },
    payload: JSON.stringify(body),
  })
}

export function call(
  hub: Hub,
  person: Person,
  method: 'GET' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: object,
) {
  return hub.app.inject({
    method,
    url,
    headers: {
      origin: TEST_ORIGIN,
      cookie: person.cookie,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { payload: JSON.stringify(body) } : {}),
  })
}

export const INVITE_MEMBER = '/api/auth/organization/invite-member'
export const ACCEPT_INVITATION = '/api/auth/organization/accept-invitation'
export const CANCEL_INVITATION = '/api/auth/organization/cancel-invitation'
export const LIST_INVITATIONS = '/api/auth/organization/list-invitations'
export const REMOVE_MEMBER = '/api/auth/organization/remove-member'
export const UPDATE_MEMBER_ROLE = '/api/auth/organization/update-member-role'
export const LEAVE = '/api/auth/organization/leave'
export const LIST_MEMBERS = '/api/auth/organization/list-members'
export const LIST_ROLES = '/api/auth/organization/list-roles'
export const CREATE_ROLE = '/api/auth/organization/create-role'
export const UPDATE_ROLE = '/api/auth/organization/update-role'
export const DELETE_ROLE = '/api/auth/organization/delete-role'
export const INVITATION_PASSWORD = '/api/auth/invitation/password'
export const INVITATION_DECLINE = '/api/auth/invitation/decline'

/**
 * A request to the library's own endpoints as a person: from a fresh address unless `address` says,
 * so the limiter counts only what a test sends from one.
 */
export function libraryCall(
  hub: Hub,
  person: Person | undefined,
  input: { method: 'GET' | 'POST'; url: string; body?: unknown; address?: string },
) {
  const address = input.address ?? `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  return hub.app.inject({
    method: input.method,
    url: input.url,
    headers: {
      ...WRITE_HEADERS,
      'cf-connecting-ip': address,
      ...(person === undefined ? {} : { cookie: person.cookie }),
    },
    ...(input.method === 'POST' ? { payload: JSON.stringify(input.body ?? {}) } : {}),
  })
}

/** The person invites into the company through the library's endpoint; the answer is its row. */
export function inviteMember(
  hub: Hub,
  person: Person,
  body: { email: string; role: string; organizationId: string; resend?: boolean },
  address?: string,
) {
  return libraryCall(hub, person, { method: 'POST', url: INVITE_MEMBER, body, address })
}

/** The library does not wait for the e-mail, so a test waits until the mail server holds `count`. */
export async function mailed(hub: MailHub, count = 1) {
  for (let waited = 0; hub.mail.sent.length < count && waited < 5_000; waited += 20) {
    await setTimeout(20)
  }
  return hub.mail.sent
}

export function acceptInvitation(hub: Hub, person: Person, invitationId: string) {
  return libraryCall(hub, person, {
    method: 'POST',
    url: ACCEPT_INVITATION,
    body: { invitationId },
  })
}

export function codeOf(response: { json(): unknown }): unknown {
  return Object(response.json()).code
}

/**
 * A company as its rows, with `ownerId` its owner: since step 4.2 only the Operations Central
 * creates one, and it is born with no member. Its owner has chosen a nickname, unless `nickname`
 * says `null`.
 */
export async function plantCompany(
  test: TestDatabase,
  ownerId: string,
  name = 'Empresa Teste',
  nickname?: string | null,
) {
  const companyId = id()
  await test.asOwner(
    `insert into auth.company (id, name, slug, created_at, attempt_key, nickname)
      values ($1, $2, $1, now(), $1, $3)`,
    [companyId, name, nickname === undefined ? `empresa-${companyId.slice(0, 8)}` : nickname],
  )
  await test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at)
      values ($1, $2, $3, 'owner', now())`,
    [id(), companyId, ownerId],
  )
  for (const row of seededRoles(TEST_ROLES, CompanyId.parse(companyId))) {
    await test.asOwner(
      `insert into auth.organization_role (id, company_id, role, permission, label, created_at)
        values ($1, $2, $3, $4, $5, now())`,
      [row.id, companyId, row.role, row.permission, row.label],
    )
  }
  return companyId
}

/** A person with a password who is a member of the company at the role, planted as `plantCompany` is. */
export async function memberOn(hub: Hub, companyId: string, who: Who, role: string) {
  const person = await personOn(hub, who)
  await hub.test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at)
      values ($1, $2, $3, $4, now())`,
    [id(), companyId, person.id, role],
  )
  return person
}

/**
 * Ana owns Empresa Teste, as a person and not the operator, who is never a member (step 4.2);
 * `invite` has her invite as an administrator.
 */
export async function companyOn(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  async function invite(email = INVITEE): Promise<string> {
    const body = { email, role: 'admin', organizationId: companyId }
    const response = await inviteMember(hub, ana, body)
    assert.equal(response.statusCode, 200, response.body)
    return String(Object(response.json()).id)
  }
  return { hub, ana, companyId, invite }
}

/** The library's id of the person's membership in the company: the endpoints of members name it. */
export async function memberIdOf(hub: Hub, companyId: string, personId: string): Promise<string> {
  const rows = await hub.test.asOwner(
    'select id from auth.member where company_id = $1 and user_id = $2',
    [companyId, personId],
  )
  return String(Object(rows[0]).id ?? id())
}

/** The person takes another out of the company through the library's endpoint, as the screen does. */
export async function removeMemberOf(hub: Hub, actor: Person, companyId: string, personId: string) {
  return libraryCall(hub, actor, {
    method: 'POST',
    url: REMOVE_MEMBER,
    body: {
      memberIdOrEmail: await memberIdOf(hub, companyId, personId),
      organizationId: companyId,
    },
  })
}

/** The person creates a role through the library's endpoint with what the screen sends: the label and the connectors' statements. */
export function createRoleOf(
  hub: Hub,
  person: Person,
  companyId: string,
  input: { label: string; connectors: Record<string, readonly string[]> },
) {
  const permission = Object.fromEntries(
    Object.entries(input.connectors).map(([key, operations]) => [
      `connector_${key}`,
      [...operations],
    ]),
  )
  return libraryCall(hub, person, {
    method: 'POST',
    url: CREATE_ROLE,
    body: {
      organizationId: companyId,
      role: input.label,
      permission,
      additionalFields: { label: input.label },
    },
  })
}

/** The person changes a role's connectors through the library's endpoint. */
export function updateRoleOf(
  hub: Hub,
  person: Person,
  companyId: string,
  roleName: string,
  connectors: Record<string, readonly string[]>,
  more: Record<string, unknown> = {},
) {
  const permission = Object.fromEntries(
    Object.entries(connectors).map(([key, operations]) => [`connector_${key}`, [...operations]]),
  )
  return libraryCall(hub, person, {
    method: 'POST',
    url: UPDATE_ROLE,
    body: { organizationId: companyId, roleName, data: { permission, ...more } },
  })
}

/** The person changes another's role through the library's endpoint. */
export async function changeRoleOf(
  hub: Hub,
  actor: Person,
  companyId: string,
  personId: string,
  role: string,
) {
  return libraryCall(hub, actor, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: { memberId: await memberIdOf(hub, companyId, personId), role, organizationId: companyId },
  })
}
