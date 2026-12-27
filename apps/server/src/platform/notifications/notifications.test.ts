import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { call, post } from '../../testing/test-hub.ts'
import { codeOf, memberOn, plantCompany } from '../identity/test-library.ts'
import { bellOf, changed, notifying } from './test-notifications.ts'

const BIA = { name: 'Bia Souza', email: 'bia@example.test' }

test('o sino: só as da pessoa, da mais nova para a mais velha, 30 por página, com as não lidas; marcar lê só as dela', async (t) => {
  const on = await notifying(t)
  const bia = await memberOn(on.hub, on.companyId, BIA, 'member')
  const other = await plantCompany(on.hub.test, on.ana.id, 'Outra Empresa')
  // Each at its own second, the later the newer.
  for (let second = 0; second < 31; second += 1) {
    const at = new Date(Date.UTC(2026, 10, 1, 9, 0, second))
    await on.hub.notify.treatmentChanged(changed(on, [on.ana.id], ['venda'], at))
  }
  await on.hub.notify.treatmentChanged(changed({ companyId: other }, [on.ana.id], ['venda']))
  await on.hub.notify.treatmentChanged(changed(on, [bia.id], ['venda']))

  const first = await bellOf(on.hub, on.ana, on.company)
  assert.equal(first.notifications.length, 30)
  assert.equal(first.unread, 31)
  const newestFirst = Array.from({ length: 31 }, (_, index) =>
    new Date(Date.UTC(2026, 10, 1, 9, 0, 30 - index)).toISOString(),
  )
  assert.deepEqual(
    first.notifications.map((each) => each.createdAt),
    newestFirst.slice(0, 30),
  )
  assert.equal(first.next.kind, 'MORE')
  const page = first.next.kind === 'MORE' ? first.next.page : ''
  const second = await bellOf(on.hub, on.ana, on.company, page)
  assert.deepEqual(
    second.notifications.map((each) => each.createdAt),
    newestFirst.slice(30),
  )
  assert.deepEqual(second.next, { kind: 'END' })
  const tampered = await call(
    on.hub,
    on.ana,
    'GET',
    `${on.company}/notifications?page=${Buffer.from('x').toString('base64url')}`,
  )
  assert.deepEqual([tampered.statusCode, codeOf(tampered)], [400, 'REQUEST_MALFORMED'])
})

test('o sino: marcar lê só as da pessoa, as nomeadas ou todas; repetir não muda nada', async (t) => {
  const on = await notifying(t)
  const bia = await memberOn(on.hub, on.companyId, BIA, 'member')
  const other = await plantCompany(on.hub.test, on.ana.id, 'Outra Empresa')
  await on.hub.notify.treatmentChanged(changed(on, [on.ana.id], ['venda', 'compra', 'nota']))
  await on.hub.notify.treatmentChanged(changed({ companyId: other }, [on.ana.id], ['venda']))
  await on.hub.notify.treatmentChanged(changed(on, [bia.id], ['venda']))
  const read = `${on.company}/notifications/read`

  const biasOwn = (await bellOf(on.hub, bia, on.company)).notifications.map((each) => each.id)
  assert.equal(biasOwn.length, 1, 'um membro lê as suas')
  assert.equal((await post(on.hub, on.ana, read, { ids: biasOwn })).statusCode, 204)
  assert.equal((await bellOf(on.hub, bia, on.company)).unread, 1, 'a de outra pessoa não é marcada')

  const [newest] = (await bellOf(on.hub, on.ana, on.company)).notifications
  assert.equal((await post(on.hub, on.ana, read, { ids: [newest?.id] })).statusCode, 204)
  const afterSome = await bellOf(on.hub, on.ana, on.company)
  assert.equal(afterSome.unread, 2)
  assert.deepEqual(
    afterSome.notifications.map((each) => each.read),
    [true, false, false],
  )
  assert.equal((await post(on.hub, on.ana, read, { ids: [newest?.id] })).statusCode, 204)
  assert.equal((await bellOf(on.hub, on.ana, on.company)).unread, 2)

  assert.equal((await post(on.hub, on.ana, read, { all: true })).statusCode, 204)
  assert.equal((await bellOf(on.hub, on.ana, on.company)).unread, 0)
  assert.equal((await bellOf(on.hub, bia, on.company)).unread, 1, 'marcar todas é só das dela')
  const elsewhere = await bellOf(on.hub, on.ana, `/api/companies/${other}`)
  assert.equal(elsewhere.unread, 1, 'a de outra empresa não é marcada')
})

test('o sino: quem não é da empresa recebe NOT_FOUND, e uma marcação inválida REQUEST_MALFORMED', async (t) => {
  const on = await notifying(t)
  const stranger = await memberOn(
    on.hub,
    await plantCompany(on.hub.test, on.ana.id, 'Outra Empresa'),
    BIA,
    'member',
  )
  const listed = await call(on.hub, stranger, 'GET', `${on.company}/notifications`)
  assert.deepEqual([listed.statusCode, codeOf(listed)], [404, 'NOT_FOUND'])
  const marked = await post(on.hub, stranger, `${on.company}/notifications/read`, { all: true })
  assert.deepEqual([marked.statusCode, codeOf(marked)], [404, 'NOT_FOUND'])
  for (const body of [
    {},
    { ids: [] },
    { all: false },
    { ids: ['x'] },
    { ids: [randomUUID()], all: true },
  ]) {
    const refused = await post(on.hub, on.ana, `${on.company}/notifications/read`, body)
    assert.deepEqual(
      [refused.statusCode, codeOf(refused)],
      [400, 'REQUEST_MALFORMED'],
      JSON.stringify(body),
    )
  }
})

test('a remoção: as notificações saem com a pessoa e com a empresa', async (t) => {
  const on = await notifying(t)
  const bia = await memberOn(on.hub, on.companyId, BIA, 'member')
  const other = await plantCompany(on.hub.test, on.ana.id, 'Outra Empresa')
  await on.hub.notify.treatmentChanged(changed(on, [on.ana.id, bia.id], ['venda']))
  await on.hub.notify.treatmentChanged(changed({ companyId: other }, [on.ana.id], ['venda']))
  function count() {
    return on.hub.test.asOwner('select count(*)::int as n from notifications.notification')
  }
  assert.deepEqual(await count(), [{ n: 3 }])
  await on.hub.test.asOwner('delete from auth.member where company_id = $1 and user_id = $2', [
    on.companyId,
    bia.id,
  ])
  assert.deepEqual(await count(), [{ n: 2 }])
  await on.hub.test.asOwner('delete from auth.member where company_id = $1', [other])
  await on.hub.test.asOwner('delete from auth.company where id = $1', [other])
  assert.deepEqual(await count(), [{ n: 1 }])
})

test('o sino ordena pelo microssegundo: duas linhas do mesmo milissegundo ficam na ordem do banco', async (t) => {
  const on = await notifying(t)
  const insert = `insert into notifications.notification
      (id, company_id, person_id, kind, model_name, run_id, created_at)
    values ($1::uuid, $2, $3, 'TREATMENT_HELD', 'silver__venda', $1::text, $4::timestamptz)`
  const older = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  const newer = '00000000-0000-4000-8000-000000000000'
  for (const [id, at] of [
    [older, '2026-11-05T09:00:00.000100Z'],
    [newer, '2026-11-05T09:00:00.000900Z'],
  ]) {
    await on.hub.test.asOwner(insert, [id, on.companyId, on.ana.id, at])
  }
  const bell = await bellOf(on.hub, on.ana, on.company)
  assert.deepEqual(
    bell.notifications.map((each) => each.id),
    [newer, older],
  )
})

test('avisos de tratamento: a página, o número e a marcação leem os avisos com a continuação de hoje; o insert repetido não grava nada', async (t) => {
  const on = await notifying(t)
  const bia = await memberOn(on.hub, on.companyId, BIA, 'admin')
  const first = changed(on, [on.ana.id, bia.id], ['venda', 'compra', 'nota'])
  await on.hub.notify.treatmentChanged(first)
  await on.hub.notify.treatmentChanged(first)

  const bell = await bellOf(on.hub, on.ana, on.company)
  assert.deepEqual(
    bell.notifications.map((each) => [each.kind, each.table ?? null, each.read]),
    [
      ['TREATMENT_HELD', null, false],
      ['TREATMENT_HELD', null, false],
      ['TREATMENT_HELD', null, false],
    ],
    'the table of a notice is null once it left',
  )
  assert.equal(bell.unread, 3)
  assert.equal((await bellOf(on.hub, bia, on.company)).unread, 3, 'each one has their own')
  assert.equal(on.mail.sent.length, 6, 'a repeated insert writes and mails nothing')

  const [newest] = bell.notifications
  assert.equal(
    (await post(on.hub, on.ana, `${on.company}/notifications/read`, { ids: [newest?.id] }))
      .statusCode,
    204,
  )
  assert.equal((await bellOf(on.hub, on.ana, on.company)).unread, 2)
  assert.equal(
    (await post(on.hub, on.ana, `${on.company}/notifications/read`, { all: true })).statusCode,
    204,
  )
  assert.equal((await bellOf(on.hub, on.ana, on.company)).unread, 0)
  assert.equal((await bellOf(on.hub, bia, on.company)).unread, 3, 'marcar é só das dela')
})

test('os avisos de automação ainda gravados ficam fora do sino: da lista, das páginas, do número e da marcação', async (t) => {
  const on = await notifying(t)
  // Newer than the treatment notice and more than a page of them.
  await on.hub.test.asOwner(
    `insert into notifications.notification
       (id, company_id, person_id, kind, automation_id, automation_name, run_id, created_at)
     select id, $1, $2, 'AUTOMATION_PAUSED', 'automation', 'Resumo', id::text, now() + interval '1 hour'
       from (select gen_random_uuid() as id from generate_series(1, 31)) as stored`,
    [on.companyId, on.ana.id],
  )
  await on.hub.notify.treatmentChanged(changed(on, [on.ana.id], ['venda']))

  const bell = await bellOf(on.hub, on.ana, on.company)
  assert.deepEqual(
    bell.notifications.map((each) => each.kind),
    ['TREATMENT_HELD'],
  )
  assert.equal(bell.unread, 1)
  assert.deepEqual(bell.next, { kind: 'END' })
  const read = `${on.company}/notifications/read`
  assert.equal((await post(on.hub, on.ana, read, { all: true })).statusCode, 204)
  const stored = await on.hub.test.asOwner(
    `select count(*)::int as n from notifications.notification
      where kind = 'AUTOMATION_PAUSED' and read_at is null`,
  )
  assert.deepEqual(stored, [{ n: 31 }])
})

test('#1630: 31 avisos do mesmo instante passam em páginas, sem repetir e sem pular', async (t) => {
  const on = await notifying(t)
  const names = Array.from({ length: 31 }, (_, index) => `tabela_${index}`)
  await on.hub.notify.treatmentChanged(
    changed(on, [on.ana.id], names, new Date('2026-12-09T12:00:00Z')),
  )
  const first = await bellOf(on.hub, on.ana, on.company)
  assert.equal(first.notifications.length, 30)
  assert.equal(first.next.kind, 'MORE')
  const page = first.next.kind === 'MORE' ? first.next.page : ''
  const second = await bellOf(on.hub, on.ana, on.company, page)
  assert.equal(second.notifications.length, 1)
  assert.deepEqual(second.next, { kind: 'END' })
  const ids = [...first.notifications, ...second.notifications].map((each) => each.id)
  assert.equal(new Set(ids).size, 31, 'no repeat')
  const stored = await on.hub.test.asOwner('select id from notifications.notification')
  assert.deepEqual(new Set(ids), new Set(stored.map((row) => row.id)), 'no skip')
  assert.equal(new Set(first.notifications.map((each) => each.createdAt)).size, 1, 'one instant')
})
