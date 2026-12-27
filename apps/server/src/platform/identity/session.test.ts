import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hub } from '../../testing/test-hub.ts'
import {
  ANA_ACCOUNT,
  hubWithAna,
  problem,
  read,
  refusal,
  SESSION_COOKIE,
  signedAs,
  signedIn,
  signOut,
} from '../../testing/test-hub.ts'
import { ageTo } from './test-session-age.ts'

async function signedOutRead(hub: Hub, cookie?: string) {
  const response = await read(hub, cookie)
  assert.equal(response.statusCode, 200, String(cookie))
  assert.equal(response.json(), null, String(cookie))
}

const SIGNED_IN = ANA_ACCOUNT.id

test('cópia do banco: o cookie abre; sem cookie, com o token cru da tabela ou com assinatura forjada, ninguém', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  const ok = await read(hub, cookie)
  assert.equal(ok.statusCode, 200)
  assert.equal(signedAs(ok), SIGNED_IN)
  const [row] = await hub.test.asOwner('select token from auth.session')
  const forged = `${cookie.split('.')[0]}.${'A'.repeat(43)}%3D`
  for (const attempt of [undefined, `__Host-conexus_session=${String(row?.token)}`, forged]) {
    await signedOutRead(hub, attempt)
  }
})

test('linha apagada: a sessão apagada no banco não abre mais', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  await hub.test.asOwner('delete from auth.session')
  await signedOutRead(hub, cookie)
})

test('prazo ocioso: sem uso há mais de 1800 s, ninguém; usada depois de 60 s, volta com o cookie renovado', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  await hub.test.asOwner(`update auth.session set expires_at = now() + interval '1739 seconds'`)
  const renewed = await read(hub, cookie)
  assert.equal(renewed.statusCode, 200)
  assert.match(String(renewed.headers['set-cookie']), SESSION_COOKIE)
  const [left] = await hub.test.asOwner(
    `select expires_at > now() + interval '1790 seconds' as renewed from auth.session`,
  )
  assert.deepEqual(left, { renewed: true })
  await hub.test.asOwner(`update auth.session set expires_at = now() - interval '1 second'`)
  await signedOutRead(hub, cookie)
})

test('prazo total: usada a cada 25 min, aberta até 8 h e ninguém depois; a linha some', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  for (let minutes = 25; minutes <= 475; minutes += 25) {
    await ageTo(hub, minutes * 60)
    assert.equal(signedAs(await read(hub, cookie)), SIGNED_IN, `${minutes} min`)
  }
  await ageTo(hub, 8 * 60 * 60 - 1)
  assert.equal(signedAs(await read(hub, cookie)), SIGNED_IN, '8 h menos 1 s')
  await ageTo(hub, 8 * 60 * 60 + 1)
  await signedOutRead(hub, cookie)
  assert.deepEqual(await hub.test.asOwner('select count(*)::int as rows from auth.session'), [
    { rows: 0 },
  ])
})

test('prazo total, sessão renovada pela versão anterior além de 8 h: a primeira leitura protegida às 8 h 1 min, 401', async (t) => {
  const hub = await hubWithAna(t)
  for (const renewed of ['2 minutes', '30 seconds']) {
    const cookie = await signedIn(hub)
    await hub.test.asOwner(
      `update auth.session set created_at = now() - interval '8 hours 1 minute',
        updated_at = now() - $1::interval, expires_at = now() - $1::interval + interval '30 minutes'`,
      [renewed],
    )
    for (const attempt of ['primeira', 'segunda']) {
      const response = await hub.app.inject({
        method: 'GET',
        url: '/api/companies',
        headers: { cookie },
      })
      assert.deepEqual(
        [response.statusCode, Object(response.json()).code],
        [401, 'SESSION_REQUIRED'],
        `renovada há ${renewed}, ${attempt} leitura`,
      )
    }
    await hub.test.asOwner('delete from auth.session')
  }
})

test('sair: 200, a linha some, o cookie expira; o mesmo cookie em seguida, ninguém', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  const response = await signOut(hub, cookie)
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { success: true })
  assert.ok(
    [response.headers['set-cookie']]
      .flat()
      .includes('__Host-conexus_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax'),
    String(response.headers['set-cookie']),
  )
  assert.deepEqual(await hub.test.asOwner('select count(*)::int as rows from auth.session'), [
    { rows: 0 },
  ])
  await signedOutRead(hub, cookie)
})

test('sair com o banco fora: com o DELETE recusado pelo banco, 503, cookie mantido e sessão viva', async (t) => {
  const hub = await hubWithAna(t)
  const cookie = await signedIn(hub)
  await hub.test.asOwner('revoke delete on auth.session from hub_runtime')
  const response = await signOut(hub, cookie)
  assert.equal(response.statusCode, 503)
  assert.deepEqual(
    problem(response),
    refusal('DATABASE_UNAVAILABLE', 503, 'O banco do Conexus não respondeu.'),
  )
  assert.deepEqual([response.headers['set-cookie']].flat().filter(Boolean), [])
  assert.equal(signedAs(await read(hub, cookie)), SIGNED_IN)
})
