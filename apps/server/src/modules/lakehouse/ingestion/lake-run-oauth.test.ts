// A round of a system the company signs in to at the provider (#1844): the Hub renews the login at
// the round's start and the task gets only the access key.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { CompanyId, ConnectionId } from '@conexus/contracts'
import { z } from 'zod'
import { testAws } from '../../../infra/aws/test-aws.ts'
import { awsServer } from '../../../infra/aws/test-aws-server.ts'
import { plantCompany } from '../../../platform/identity/test-library.ts'
import { ANA_OWNER, hubWithLog, personOn } from '../../../testing/test-hub.ts'
import {
  completeOf,
  consentAt,
  forward,
  googleAgendaOn,
  plantSignedIn,
  startOf,
  testOf,
} from '../../connectors/test-connections.ts'
import { plantCopy, queued, runsOn, sentOf, specOf, testClock } from './test-lake-run.ts'

type Token = {
  mode: 'pass' | 'unreadable' | 'down' | 'wrong-secret'
  renewals: string[]
  slowMs: number
}

/** In front of the double: counts each renewal and answers it as `token.mode` says. */
function counting(t: TestContext, token: Token) {
  return async (origin: string) => {
    const server = createServer(async (incoming, outgoing) => {
      const chunks: Buffer[] = []
      for await (const chunk of incoming) chunks.push(z.instanceof(Buffer).parse(chunk))
      let body = Buffer.concat(chunks)
      if (incoming.url === '/token' && body.toString('utf8').includes('grant_type=refresh_token')) {
        token.renewals.push(body.toString('utf8'))
        await sleep(token.slowMs)
        if (token.mode === 'wrong-secret') {
          const form = new URLSearchParams(body.toString('utf8'))
          form.set('client_secret', 'outro-segredo')
          body = Buffer.from(form.toString())
        } else if (token.mode !== 'pass') {
          const [status, answer] = token.mode === 'down' ? [503, '{}'] : [200, '{"token":"?"}']
          outgoing.writeHead(status, { 'content-type': 'application/json' }).end(answer)
          return
        }
      }
      delete incoming.headers['content-length']
      const answered = await forward(origin, incoming, body)
      outgoing.writeHead(answered.status, answered.headers)
      outgoing.end(answered.body)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const { port } = z.object({ port: z.number() }).parse(server.address())
    return `http://127.0.0.1:${port}`
  }
}

/** Empresa Teste with Agenda Google linked and Eventos marked for the lake. */
async function agendaCopyOn(t: TestContext) {
  const aws = await awsServer(t)
  const clock = testClock()
  aws.start.now = clock.now
  const token: Token = { mode: 'pass', renewals: [], slowMs: 0 }
  const google = await googleAgendaOn(t, {
    change: (config) => ({ ...config, aws: testAws(aws.endpoint.href, aws.credentialsFile) }),
    through: counting(t, token),
  })
  const { hub, ana, fake, base } = google
  const companyId = CompanyId.parse(google.companyId)
  const started = await startOf(hub, ana, companyId, {
    connector: 'google-agenda',
    name: 'Agenda da loja',
  })
  const back = await consentAt(Object(started.json()).url)
  const linked = await completeOf(hub, ana, companyId, back.signInId, { code: back.code })
  assert.equal(linked.statusCode, 200, linked.body)
  const connection = ConnectionId.parse(Object(linked.json()).connection.id)
  const tables = [{ source: 'eventos', name: 'google_agenda__eventos' }]
  await plantCopy(hub, { companyId, connector: 'google-agenda', connection, tables })
  const { runs, lines, at } = await runsOn(t, hub, { companyId, clock })

  /** A round as the clock starts it, with no person, to the end of its start. */
  async function round() {
    const run = queued(await runs.iniciarRodada(at, connection, 'CLOCK'))
    await runs.idle()
    const [row] = await hub.test.asOwner(
      `select outcome, code, system_status, system_code from copies.lake_run where id = $1`,
      [run],
    )
    return { run, row }
  }
  async function stateOf() {
    const [row] = await hub.test.asOwner(
      'select state, refresh_until from connectors.connection where id = $1',
      [connection],
    )
    return row
  }
  async function testar() {
    return Object((await testOf(hub, ana, base, connection)).json())
  }
  async function signInAgain() {
    const asked = await startOf(hub, ana, companyId, { connectionId: connection })
    const answer = await consentAt(Object(asked.json()).url)
    const done = await completeOf(hub, ana, companyId, answer.signInId, { code: answer.code })
    assert.equal(done.statusCode, 200, done.body)
  }
  return {
    signInAgain,
    hub,
    aws,
    fake,
    token,
    runs,
    lines,
    at,
    companyId,
    connection,
    round,
    stateOf,
    testar,
  }
}

type On = Awaited<ReturnType<typeof agendaCopyOn>>

function ended(code: string, system: [number, string] | null = null) {
  return {
    outcome: 'ERROR',
    code,
    system_status: system?.[0] ?? null,
    system_code: system?.[1] ?? null,
  }
}

function noMachine(on: On, run: string) {
  assert.deepEqual(sentOf(on, run), [], 'no machine')
  assert.equal(on.aws.parameters().length, 0, 'nothing written')
}

test('a rodada do relógio renova o login e a tarefa leva só a chave de acesso', async (t) => {
  const on = await agendaCopyOn(t)
  const { run, row } = await on.round()
  assert.deepEqual(row, { outcome: null, code: null, system_status: null, system_code: null })
  const spec = specOf(on, run)
  assert.equal(spec.connector, 'google-agenda')
  assert.deepEqual(Object.keys(spec.credential), ['access'])
  assert.equal(on.token.renewals.length, 1, 'renewed at the start of the round')
  const sent = new URLSearchParams(on.token.renewals[0])
  const held = JSON.stringify(spec)
  for (const secret of [sent.get('refresh_token') ?? '', on.fake.app.clientSecret]) {
    assert.ok(secret.length > 0)
    assert.equal(held.includes(secret), false, 'the renewal key and the app secret stay in the Hub')
    assert.equal(JSON.stringify(on.lines).includes(secret), false)
  }
  const credential: Record<string, string> = spec.credential
  assert.equal(JSON.stringify(on.lines).includes(credential.access ?? ''), false)
  assert.equal(sentOf(on, run).length, 1)
  const [columns] = await on.hub.test.asOwner(
    `select jsonb_array_length(columns) as count from copies.lake_table where connection_id = $1`,
    [on.connection],
  )
  assert.deepEqual(columns, { count: 18 })
})

test('o login recusado encerra a rodada sem máquina, a ligação fica recusada, e a próxima nem chama o Google', async (t) => {
  const on = await agendaCopyOn(t)
  on.fake.switches.revoke = true
  const refused = await on.round()
  assert.deepEqual(refused.row, ended('COPY_SOURCE_NEEDS_REAUTH', [400, 'invalid_grant']))
  noMachine(on, refused.run)
  assert.deepEqual(await on.stateOf(), { state: 'NEEDS_REAUTH', refresh_until: null })
  const again = await on.round()
  assert.deepEqual(again.row, ended('COPY_SOURCE_NEEDS_REAUTH'))
  noMachine(on, again.run)
  assert.equal(on.token.renewals.length, 1, 'the refused login is not asked again')
})

test('a tarefa que diz login recusado não marca: ela levava uma chave de acesso de uma hora', async (t) => {
  const on = await agendaCopyOn(t)
  const before = await on.stateOf()
  const { run } = await on.round()
  await on.runs.closeLakeRun(on.at, {
    run,
    end: { kind: 'ERROR', code: 'COPY_SOURCE_NEEDS_REAUTH', table: null, system: null },
    tables: [],
    cause: 'RESULT',
  })
  assert.deepEqual(await on.stateOf(), before)
})

test('o Google fora do ar ou ilegível encerra a rodada com o motivo, e a ligação fica como estava', async (t) => {
  const on = await agendaCopyOn(t)
  const before = await on.stateOf()
  for (const [mode, code, status] of [
    ['down', 'COPY_SOURCE_UNREACHABLE', 503],
    ['unreadable', 'COPY_SOURCE_UNREADABLE', 200],
  ] as const) {
    on.token.mode = mode
    const { run, row } = await on.round()
    assert.deepEqual([Object(row).code, Object(row).system_status], [code, status], mode)
    noMachine(on, run)
    assert.deepEqual(await on.stateOf(), before, mode)
  }
})

test('o app recusado encerra a rodada como recusa da fonte', async (t) => {
  const on = await agendaCopyOn(t)
  on.token.mode = 'wrong-secret'
  const refused = await on.round()
  assert.deepEqual(refused.row, ended('COPY_SOURCE_REFUSED', [401, 'invalid_client']))
  noMachine(on, refused.run)
})

test('sem as chaves do app na instalação, a rodada encerra como recusa da fonte', async (t) => {
  const aws = await awsServer(t)
  const clock = testClock()
  aws.start.now = clock.now
  const hub = await hubWithLog(t, (config) => ({
    ...config,
    aws: testAws(aws.endpoint.href, aws.credentialsFile),
  }))
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id))
  const connector = 'google-agenda'
  const connection = await plantSignedIn(hub, { companyId, connector, linkedBy: ana.id })
  const tables = [{ source: 'eventos', name: 'google_agenda__eventos' }]
  await plantCopy(hub, { companyId, connector, connection, tables })
  const { runs, at } = await runsOn(t, hub, { companyId, clock })
  const run = queued(await runs.iniciarRodada(at, connection, 'CLOCK'))
  await runs.idle()
  const [row] = await hub.test.asOwner(`select outcome, code from copies.lake_run where id = $1`, [
    run,
  ])
  assert.deepEqual(row, { outcome: 'ERROR', code: 'COPY_SOURCE_REFUSED' })
  assert.equal(aws.parameters().length, 0)
})

test('o Testar que chega com a renovação da rodada em voo espera por ela: uma só renovação', async (t) => {
  const on = await agendaCopyOn(t)
  // The key Testar holds ended, so it needs a new one as well.
  on.fake.expireAccess()
  on.token.slowMs = 300
  const round = on.round()
  while (on.token.renewals.length === 0) await sleep(10)
  const [checked, { run }] = await Promise.all([on.testar(), round])
  assert.equal(checked.result, 'WORKING')
  assert.equal(sentOf(on, run).length, 1)
  assert.equal(on.token.renewals.length, 1)
})

test('Conectar de novo com outra conta do Google recomeça a cópia; com a mesma conta, não', async (t) => {
  const on = await agendaCopyOn(t)
  const HELD = 'bronze/google_agenda__eventos'
  function endRounds() {
    return on.hub.test.asOwner(
      `update copies.lake_run set ended_at = now(), outcome = 'COMPLETE' where ended_at is null`,
    )
  }
  async function again(account: string | null) {
    await endRounds()
    // Before the sign-in: the stored account is what the copy's rows are told by.
    if (account !== null)
      await on.hub.test.asOwner('update connectors.connection set account_ref = $1', [account])
    on.aws.seedTables(HELD)
    await on.signInAgain()
    await on.round()
    return on.aws.tables()
  }

  assert.deepEqual(await again(null), [HELD])
  // The double signs one account in, so the stored one is the other.
  assert.deepEqual(await again('100000000000000000009'), [])
})
