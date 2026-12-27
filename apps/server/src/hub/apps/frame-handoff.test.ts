import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, plantCompany } from '../../platform/identity/test-library.ts'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import type { Hub } from '../../testing/test-hub.ts'
import { CARLA, call, personOn } from '../../testing/test-hub.ts'
import {
  browser,
  companyWithApps,
  ESTOQUE_PREVIA,
  frameHandoff,
  handoff,
  PEDIDOS,
  PEDIDOS_PREVIA,
  passes,
} from './test-handoff.ts'

function redeem(hub: Hub, body: { host: string; code: string; binding: string }) {
  return hub.edge.inject({
    method: 'POST',
    url: '/api/app-sessions',
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify(body),
  })
}

function codeIn(response: { json(): unknown }): string {
  return String(new URL(String(Object(response.json()).location)).searchParams.get('code'))
}

test('passagem do iframe: o membro com sessão recebe {location} no host da Prévia, com o passe do vínculo', async (t) => {
  const { hub, bruno } = await companyWithApps(t)
  const { hash } = browser()
  const made = await frameHandoff(hub, bruno, { host: PEDIDOS_PREVIA, binding: hash })
  assert.equal(made.statusCode, 200)
  const location = new URL(String(Object(made.json()).location))
  assert.equal(location.origin, `https://${PEDIDOS_PREVIA}.apps.example.test`)
  assert.equal(location.pathname, '/__conexus/passagem')
  assert.match(codeIn(made), /^[A-Za-z0-9_-]{43}$/)
  const [row] = await hub.test.asOwner(`select binding_hash, host_label from apps.handoff`)
  assert.deepEqual(row, { binding_hash: hash, host_label: PEDIDOS_PREVIA })
  const sameOrigin = await frameHandoff(
    hub,
    bruno,
    { host: PEDIDOS_PREVIA, binding: hash },
    { origin: TEST_ORIGIN, 'sec-fetch-site': 'same-origin' },
  )
  assert.equal(sameOrigin.statusCode, 200)
  assert.equal(await passes(hub), 2)
  const tab = browser().hash
  assert.equal((await handoff(hub, bruno, { host: PEDIDOS, binding: tab })).statusCode, 303)
  assert.deepEqual(
    await hub.test.asOwner(`select host_label from apps.handoff where binding_hash = $1`, [tab]),
    [{ host_label: PEDIDOS }],
  )
})

test('passagem do iframe: outra empresa, host desconhecido ou Projeto apagado 404; sem sessão 401; de fora 403; nenhum passe', async (t) => {
  const { hub, ana, bruno, project } = await companyWithApps(t)
  const { hash } = browser()
  const carla = await personOn(hub, CARLA)
  await plantCompany(hub.test, carla.id, 'Empresa C', 'empresa-c')
  const answers: { statusCode: number; json(): unknown }[] = [
    await frameHandoff(hub, bruno, { host: PEDIDOS, binding: hash }),
    await frameHandoff(hub, carla, { host: PEDIDOS_PREVIA, binding: hash }),
    await frameHandoff(hub, bruno, { host: 'nada--empresa-a--previa', binding: hash }),
  ]
  assert.equal((await call(hub, ana, 'DELETE', project, { name: 'Pedidos' })).statusCode, 204)
  answers.push(await frameHandoff(hub, bruno, { host: PEDIDOS_PREVIA, binding: hash }))
  answers.push(await frameHandoff(hub, bruno, { host: ESTOQUE_PREVIA, binding: 'curto' }))
  answers.push(await frameHandoff(hub, undefined, { host: ESTOQUE_PREVIA, binding: hash }))
  answers.push(
    await frameHandoff(
      hub,
      bruno,
      { host: ESTOQUE_PREVIA, binding: hash },
      { origin: `https://${ESTOQUE_PREVIA}.apps.example.test` },
    ),
  )
  answers.push(
    await frameHandoff(
      hub,
      bruno,
      { host: ESTOQUE_PREVIA, binding: hash },
      { origin: TEST_ORIGIN, 'sec-fetch-site': 'cross-site' },
    ),
  )
  assert.deepEqual(
    answers.map((answer) => [answer.statusCode, codeOf(answer)]),
    [
      [400, 'REQUEST_MALFORMED'],
      [404, 'NOT_FOUND'],
      [404, 'NOT_FOUND'],
      [404, 'NOT_FOUND'],
      [400, 'REQUEST_MALFORMED'],
      [401, 'SESSION_REQUIRED'],
      [403, 'REQUEST_ORIGIN_REFUSED'],
      [403, 'REQUEST_ORIGIN_REFUSED'],
    ],
  )
  assert.equal(await passes(hub), 0)
})

test('passagem do iframe: uma vez, um navegador', async (t) => {
  const { hub, bruno } = await companyWithApps(t)
  const { binding, hash } = browser()
  const made = await frameHandoff(hub, bruno, { host: PEDIDOS_PREVIA, binding: hash })
  const code = codeIn(made)
  const other = await redeem(hub, { host: PEDIDOS_PREVIA, code, binding: browser().binding })
  const right = await redeem(hub, { host: PEDIDOS_PREVIA, code, binding })
  const again = await redeem(hub, { host: PEDIDOS_PREVIA, code, binding })
  assert.deepEqual(
    [other, right, again].map((answer) => answer.statusCode),
    [403, 201, 403],
  )
  assert.deepEqual([codeOf(other), codeOf(again)], ['APP_HANDOFF_INVALID', 'APP_HANDOFF_INVALID'])
  assert.equal(await passes(hub), 0)
})
