import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { Operation } from '@conexus/hub-api'
import * as api from '@conexus/hub-api'
import { isDeclaredOperation } from '@conexus/hub-api'
import { serveEnvironment, TEST_ORIGIN } from '../../platform/test-database.ts'
import { spawnHub } from '../../platform/test-hub-process.ts'
import type { Hub } from '../identity/test-hub.ts'
import { PASSWORD } from '../identity/test-hub.ts'
import { BIA, DORA, projectPeople } from './test-project-people.ts'

type Entry = {
  reason: 'NOT_SHARED' | 'FORBIDDEN'
  params?: Record<string, string>
  query?: string
  body?: object
}

// A valid entry for each operation with a Projeto in its path and a route, and the reason the log
// gives Bia's refusal: NOT_SHARED where her role takes the action, FORBIDDEN where it refuses first.
const ENTRIES: Record<string, Entry> = {
  getProject: { reason: 'NOT_SHARED' },
  deleteProject: { reason: 'FORBIDDEN', body: { name: 'Vendas' } },
  listProjectPeople: { reason: 'NOT_SHARED' },
  shareProject: { reason: 'NOT_SHARED', params: { personId: 'ANA' } },
  unshareProject: { reason: 'NOT_SHARED', params: { personId: 'ANA' } },
  listAppVersions: { reason: 'NOT_SHARED' },
  publishAppVersion: { reason: 'NOT_SHARED', body: { number: 1 } },
  listAppTables: { reason: 'NOT_SHARED' },
  listAppRows: { reason: 'NOT_SHARED', params: { table: 'pedido' } },
  listAppAccess: { reason: 'NOT_SHARED' },
  changeAppAccess: {
    reason: 'NOT_SHARED',
    params: { personId: 'ANA' },
    body: { role: 'vendedor' },
  },
  revokeAppAccess: { reason: 'NOT_SHARED', params: { personId: 'ANA' } },
  inviteToApp: { reason: 'NOT_SHARED', body: { email: 'eva@example.test', role: 'vendedor' } },
  cancelAppInvitation: { reason: 'NOT_SHARED', params: { invitationId: 'a'.repeat(32) } },
  listProjectConnections: { reason: 'NOT_SHARED' },
  grantProjectConnection: { reason: 'FORBIDDEN', params: { connectionId: randomUUID() } },
  revokeProjectConnection: { reason: 'FORBIDDEN', params: { connectionId: randomUUID() } },
}

// Declared with no route yet: when one gains a route, this test asks for its entry above.
const WITHOUT_ROUTE = [
  'createConversation',
  'listConversations',
  'readConversation',
  'createTool',
  'createToolVersion',
  'deleteTool',
  'getTool',
  'listTools',
  'readProjectFile',
  'readProjectSource',
]

function projectOperations(): Operation[] {
  return Object.values(api).flatMap((value) =>
    isDeclaredOperation(value) && value.path.includes('{projectId}') ? [value] : [],
  )
}

/** The doors with `{projectId}` that have a Fastify route; each must have an entry, and the rest a reason. */
function routedDoors(hub: Hub) {
  const routed = projectOperations().filter((operation) =>
    hub.app.hasRoute({
      method: operation.method,
      url: operation.path.replaceAll(/\{(\w+)\}/g, ':$1'),
    }),
  )
  const routedIds = routed.map((operation) => operation.id).sort()
  assert.deepEqual(routedIds, Object.keys(ENTRIES).sort(), 'every routed door has an entry')
  assert.deepEqual(
    projectOperations()
      .map((operation) => operation.id)
      .filter((id) => !routedIds.includes(id))
      .sort(),
    [...WITHOUT_ROUTE].sort(),
  )
  return routed
}

/** A Hub process over the test database, whose log the test reads, and a signed-in fetch to it. */
async function served(t: TestContext, runtimeUrl: Hub['test']['runtimeUrl']) {
  const { port, lines, stop } = await spawnHub(t, serveEnvironment(t, runtimeUrl))
  const base = `http://127.0.0.1:${port}`
  function send(method: string, path: string, cookie: string, body?: object) {
    return fetch(`${base}${path}`, {
      method,
      headers: {
        origin: TEST_ORIGIN,
        cookie,
        'cf-connecting-ip': '198.51.100.31',
        'idempotency-key': randomUUID(),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    })
  }
  async function cookieOf(email: string) {
    const signedIn = await send('POST', '/api/auth/sign-in/email', '', {
      email,
      password: PASSWORD,
    })
    return String(signedIn.headers.get('set-cookie')).split(';')[0] ?? ''
  }
  return { lines, stop, send, cookieOf }
}

test('cada porta com {projectId} e rota recusa Bia sem compartilhamento com 404, e o registro diz o motivo', async (t) => {
  const w = await projectPeople(t)
  const routed = routedDoors(w.hub)
  const { lines, stop, send, cookieOf } = await served(t, w.hub.test.runtimeUrl)
  const asked: string[] = []
  try {
    const cookie = await cookieOf(BIA.email)
    for (const operation of routed) {
      const entry = ENTRIES[operation.id]
      assert.ok(entry !== undefined, operation.id)
      const params: Record<string, string> = {
        companyId: w.companyId,
        projectId: w.projectId,
        ...entry.params,
      }
      if (params.personId === 'ANA') params.personId = w.ana.id
      const path = operation.path.replaceAll(/\{(\w+)\}/g, (_, name: string) =>
        String(params[name]),
      )
      const answer = await send(operation.method, `${path}${entry.query ?? ''}`, cookie, entry.body)
      assert.equal(answer.status, 404, `${operation.id}: ${await answer.text()}`)
      asked.push(operation.id)
    }
    const dora = await cookieOf(DORA.email)
    assert.equal((await send('PUT', `${w.people}/${w.bia.id}`, dora)).status, 204)
    assert.equal((await send('DELETE', `${w.people}/${w.bia.id}`, dora)).status, 204)
  } finally {
    await stop()
  }
  const reasons = lines.filter((line) => line.msg === 'NOT_FOUND').map((line) => line.reason)
  assert.deepEqual(
    asked.map((id, at) => [id, reasons[at]]),
    asked.map((id) => [id, ENTRIES[id]?.reason]),
  )
  assert.deepEqual(
    lines
      .filter((line) => ['PROJECT_SHARED', 'PROJECT_UNSHARED'].includes(String(line.msg)))
      .map((line) => [line.msg, line.by, line.projectId, line.personId]),
    [
      ['PROJECT_SHARED', w.dora.id, w.projectId, w.bia.id],
      ['PROJECT_UNSHARED', w.dora.id, w.projectId, w.bia.id],
    ],
  )
})
