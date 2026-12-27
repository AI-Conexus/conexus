import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { serveEnvironment, WRITE_HEADERS } from '../../testing/test-database.ts'
import type { MailHub } from '../../testing/test-hub.ts'
import {
  ANA_OWNER,
  BRUNO,
  CARLA,
  hubWithLog,
  hubWithMail,
  id,
  PASSWORD,
  personOn,
  read,
  signedAs,
  signIn,
} from '../../testing/test-hub.ts'
import { spawnHub } from '../../testing/test-hub-process.ts'
import { until } from '../../testing/test-until.ts'

const RECOVERIES = '/api/auth/request-password-reset'
const RESET = '/api/auth/reset-password'
const REQUESTED = {
  status: true,
  message: 'If this email exists in our system, check your email for the reset link',
}
const INVALID_TOKEN = { code: 'INVALID_TOKEN', message: 'Invalid token' }
const LINK = /https:\/\/hub\.example\.test\/set-password#token=([^&\s]+)&kind=recovery/

function ask(
  hub: MailHub,
  email: string,
  address = `198.51.100.${Math.ceil(Math.random() * 250)}`,
) {
  return hub.app.inject({
    method: 'POST',
    url: RECOVERIES,
    headers: { ...WRITE_HEADERS, 'cf-connecting-ip': address },
    payload: JSON.stringify({ email }),
  })
}

function choose(hub: MailHub, token: string, password: string) {
  return hub.app.inject({
    method: 'POST',
    url: RESET,
    headers: WRITE_HEADERS,
    payload: JSON.stringify({ token, newPassword: password }),
  })
}

/** The mail goes out after the answer, so a test waits for it where it lands. */
async function mailed(hub: MailHub, count: number): Promise<void> {
  await until(() => hub.mail.sent.length >= count, `${count} recovery mails were sent`)
  assert.equal(hub.mail.sent.length, count)
}

function tokenIn(hub: MailHub, index: number): string {
  const found = LINK.exec(hub.mail.sent[index]?.text ?? '')
  assert.ok(found?.[1], 'the mail carries the recovery link')
  return found[1]
}

async function withoutPassword(hub: MailHub, who: { name: string; email: string }) {
  await hub.test.asOwner('insert into auth.user (id, name, email) values ($1, $2, $3)', [
    id(),
    who.name,
    who.email,
  ])
}

async function ageLinks(hub: MailHub): Promise<void> {
  await hub.test.asOwner(`update auth.verification set created_at = now() - interval '2 minutes'`)
}

test('pedido: a mesma resposta com conta, sem conta e sem senha; só quem tem senha recebe, uma vez por minuto, e o link anterior para', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  await withoutPassword(hub, BRUNO)

  const unknown = await ask(hub, CARLA.email)
  const noPassword = await ask(hub, BRUNO.email)
  const known = await ask(hub, ANA_OWNER.email)
  for (const reply of [unknown, noPassword, known]) {
    assert.equal(reply.statusCode, 200)
    assert.deepEqual(reply.json(), REQUESTED)
  }
  await mailed(hub, 1)
  assert.equal(hub.mail.sent[0]?.to, ANA_OWNER.email)
  assert.match(hub.mail.sent[0]?.text ?? '', /O link vale 1 hora/)

  const [first] = await hub.test.asOwner(
    'select identifier, extract(epoch from expires_at - created_at)::int as seconds from auth.verification where value = $1',
    [ana.id],
  )
  assert.equal(first?.seconds, 3600)

  const again = await ask(hub, ANA_OWNER.email)
  assert.deepEqual([again.statusCode, again.json()], [200, REQUESTED])
  assert.deepEqual(
    await hub.test.asOwner('select identifier from auth.verification where value = $1', [ana.id]),
    [{ identifier: first?.identifier }],
  )
  assert.equal(hub.mail.sent.length, 1)

  await ageLinks(hub)
  assert.equal((await ask(hub, ANA_OWNER.email)).statusCode, 200)
  await mailed(hub, 2)
  const stale = await choose(hub, tokenIn(hub, 0), 'senha-nova-1')
  assert.deepEqual([stale.statusCode, stale.json()], [400, INVALID_TOKEN])
  assert.equal((await choose(hub, tokenIn(hub, 1), 'senha-nova-1')).statusCode, 200)
})

test('pedido: dois ao mesmo tempo enviam um só e-mail', async (t) => {
  const hub = await hubWithMail(t)
  await personOn(hub, ANA_OWNER)
  const replies = await Promise.all([ask(hub, ANA_OWNER.email), ask(hub, ANA_OWNER.email)])
  assert.deepEqual(
    replies.map((reply) => reply.statusCode),
    [200, 200],
  )
  await mailed(hub, 1)
  await sleep(300)
  assert.equal(hub.mail.sent.length, 1)
})

test('limite: o quarto pedido da mesma rede em 60 s é 429, mesmo para e-mail sem conta; outra rede pede', async (t) => {
  const hub = await hubWithMail(t)
  const address = '198.51.100.250'
  for (let attempt = 1; attempt <= 3; attempt++) {
    assert.equal((await ask(hub, CARLA.email, address)).statusCode, 200, `pedido ${attempt}`)
  }
  const fourth = await ask(hub, CARLA.email, address)
  assert.equal(fourth.statusCode, 429)
  assert.equal(fourth.json().code, undefined)
  assert.equal((await ask(hub, CARLA.email, '198.51.100.249')).statusCode, 200)
})

test('pedido malformado: sem e-mail ou com e-mail que não é texto, a biblioteca responde 400 e nada falha no Hub', async (t) => {
  const hub = await hubWithLog(t)
  for (const payload of ['{}', '{"email":5}']) {
    const answer = await hub.app.inject({
      method: 'POST',
      url: RECOVERIES,
      headers: { ...WRITE_HEADERS, 'cf-connecting-ip': '198.51.100.248' },
      payload,
    })
    assert.equal(answer.statusCode, 400, payload)
    assert.notEqual(answer.json().code, 'DATABASE_UNAVAILABLE', payload)
  }
  assert.deepEqual(hub.errors, [])
})

test('correio: o e-mail sai depois da resposta', async (t) => {
  const hub = await hubWithMail(t)
  await personOn(hub, ANA_OWNER)
  hub.mail.state.mode = 'HOLD'
  const reply = await ask(hub, ANA_OWNER.email)
  assert.equal(reply.statusCode, 200)
  assert.equal(hub.mail.sent.length, 0)
  await hub.mail.held
  hub.mail.releaseHeld()
  await mailed(hub, 1)
})

test('correio: fora do ar, o pedido é 200, o link fica e a falha é registrada pelo código', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const { port, lines, until, stop } = await spawnHub(t, serveEnvironment(t, hub.test.runtimeUrl))
  const reply = await fetch(`http://127.0.0.1:${port}${RECOVERIES}`, {
    method: 'POST',
    headers: WRITE_HEADERS,
    body: JSON.stringify({ email: ANA_OWNER.email }),
  })
  assert.equal(reply.status, 200)
  // The mail goes after the answer and shutdown does not wait for it, so the test waits on its line.
  await until('MAIL_UNAVAILABLE')
  await stop()
  assert.ok(lines.some((line) => line.msg === 'MAIL_UNAVAILABLE'))
  assert.deepEqual(
    await hub.test.asOwner(
      'select count(*)::int as links from auth.verification where value = $1',
      [ana.id],
    ),
    [{ links: 1 }],
  )
  const output = JSON.stringify(lines)
  assert.doesNotMatch(output, new RegExp(ANA_OWNER.email))
})

test('sessões: trocar a senha apaga as sessões da pessoa e só as dela; o mesmo link de novo é 422', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const bruno = await personOn(hub, BRUNO)
  const second = await signIn(hub, { email: ANA_OWNER.email, password: PASSWORD })
  assert.equal(second.statusCode, 200)
  assert.equal(signedAs(await read(hub, ana.cookie)), ana.id)

  assert.equal((await ask(hub, ANA_OWNER.email)).statusCode, 200)
  await mailed(hub, 1)
  const token = tokenIn(hub, 0)
  const chosen = await choose(hub, token, 'senha-nova-1')
  assert.equal(chosen.statusCode, 200)

  assert.equal(signedAs(await read(hub, ana.cookie)), undefined)
  assert.equal(signedAs(await read(hub, bruno.cookie)), bruno.id)
  assert.deepEqual(
    await hub.test.asOwner(
      'select count(*)::int as sessions from auth.session where user_id = $1',
      [ana.id],
    ),
    [{ sessions: 0 }],
  )
  const reused = await choose(hub, token, 'outra-senha-2')
  assert.deepEqual([reused.statusCode, reused.json()], [400, INVALID_TOKEN])
  assert.equal(
    (await signIn(hub, { email: ANA_OWNER.email, password: 'senha-nova-1' })).statusCode,
    200,
  )
})

test('o link vale uma hora: com a hora gasta, o link é recusado e a senha continua a de antes', async (t) => {
  const hub = await hubWithMail(t)
  await personOn(hub, ANA_OWNER)
  assert.equal((await ask(hub, ANA_OWNER.email)).statusCode, 200)
  await mailed(hub, 1)
  await hub.test.asOwner(`update auth.verification set expires_at = now() - interval '1 second'`)
  const late = await choose(hub, tokenIn(hub, 0), 'senha-nova-1')
  assert.deepEqual([late.statusCode, late.json()], [400, INVALID_TOKEN])
  assert.equal((await signIn(hub, { email: ANA_OWNER.email, password: PASSWORD })).statusCode, 200)
})
