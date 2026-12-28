import assert from 'node:assert/strict'
import { test } from 'node:test'
import { whenIdle } from '../../infra/database/test-idle.ts'
import { CLIENT, serveEnvironment, WRITE_HEADERS } from '../../testing/test-database.ts'
import {
  ANA_ACCOUNT,
  hubWithAna,
  PASSWORD,
  read,
  SIGN_IN,
  SIGN_OUT,
  signedIn,
  signIn,
  signOut,
} from '../../testing/test-hub.ts'
import { spawnHub } from '../../testing/test-hub-process.ts'

/** What the passes at start write: when Neon does not answer (architecture §8, decision 0048), and the copies' weekly rows pass, which writes its line even with no company. */
const START_PASS_LINES = [
  ...['NEON_FAILED', 'COMPANY_DATABASE_RENAME_FAILED', 'COPY_WHOLE_LINES'],
  ...['LAB_SEEDED', 'LAB_SEED_FAILED'],
]

test('banco dorme: depois do último pedido a cada rota, o pool chega a zero conexões', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  await signIn(hub, { email: ANA_ACCOUNT.email, password: 'senha-errada' })
  await read(hub, cookie)
  await signOut(hub, cookie)
  await whenIdle(hub.test.database)
  const open = await hub.test.asOwner(`select count(*)::int as open from pg_stat_activity
    where datname = current_database() and usename = 'hub_runtime'`)
  assert.deepEqual(open, [{ open: 0 }])
})

test('registros: entrar, recusa e sair deixam cada um o seu código, sempre com o id de rastreio, nunca o e-mail', async (t) => {
  const hub = await hubWithAna(t)
  const { port, lines, stop } = await spawnHub(t, serveEnvironment(t, hub.test.runtimeUrl))
  const origin = `http://127.0.0.1:${port}`
  async function put(password: string, ip = CLIENT) {
    const body = JSON.stringify({ email: ANA_ACCOUNT.email, password })
    return fetch(`${origin}${SIGN_IN}`, {
      method: 'POST',
      headers: { ...WRITE_HEADERS, 'cf-connecting-ip': ip },
      body,
    })
  }
  const entered = await put(PASSWORD, '198.51.100.9')
  const cookie = String(entered.headers.get('set-cookie')).split(';')[0] ?? ''
  for (let attempt = 0; attempt < 11; attempt++) await put('senha-errada')
  const out = await fetch(`${origin}${SIGN_OUT}`, {
    method: 'POST',
    headers: { ...WRITE_HEADERS, cookie },
    body: '{}',
  })
  assert.deepEqual([entered.status, out.status], [200, 200])
  await stop()
  // Served lines sit between the start and the stop; boot lines carry no request, nor do the lines
  // of the pass at start, which runs beside the requests and here finds no Neon.
  const served = lines
    .slice(
      lines.findIndex((line) => line.msg === 'LISTENING') + 1,
      lines.findIndex((line) => line.msg === 'SHUTTING_DOWN'),
    )
    .filter((line) => !START_PASS_LINES.includes(String(line.msg)))
  assert.ok(
    served.some((line) => String(line.msg).startsWith('AUTH_LIBRARY_')),
    'a library line was written',
  )
  for (const line of served) {
    assert.match(String(line.traceId), /^[0-9a-f]{32}$/, JSON.stringify(line))
  }
  const codes = new Set(served.map((line) => line.msg))
  for (const code of ['SESSION_CREATED', 'SIGN_IN_FAILED', 'SESSION_ENDED']) {
    assert.ok(codes.has(code), code)
  }
  const output = JSON.stringify(lines)
  assert.doesNotMatch(output, /ana@example\.test/)
  assert.doesNotMatch(output, new RegExp(PASSWORD))
})

test('a porta da identidade: nenhuma admissão solta; só as portas que admitem na transação do trabalho', async (t) => {
  const hub = await hubWithAna(t)
  assert.equal(Object.hasOwn(hub.identity, 'admitMember'), false)
  for (const door of ['commandAs', 'readAs'])
    assert.equal(typeof Reflect.get(hub.identity, door), 'function', door)
})
