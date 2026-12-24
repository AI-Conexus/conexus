import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { CompanyId, PersonId, TreatmentRunId } from '@conexus/hub-api'
import { call, post } from '../identity/test-hub.ts'
import { codeOf, memberOn, plantCompany } from '../identity/test-library.ts'
import { ModelName } from '../treatment/public.ts'
import { bellOf, endedRun, notifying } from './test-notifications.ts'

const BIA = { name: 'Bia Souza', email: 'bia@example.test' }

test('o aviso: a falha antes do turno avisa sem conversa; a pausa não leva conversa nem código; o passo repetido não duplica', async (t) => {
  const on = await notifying(t)
  const before = endedRun(on, {
    outcome: { kind: 'FAILED', code: 'MODEL_NO_ACCOUNT', conversationId: null },
  })
  const paused = endedRun(on, { outcome: { kind: 'SKIPPED', reason: 'OWNER_CANNOT_ASK' } })
  for (const ran of [before, paused, before, paused, before]) await on.hub.notify.automationRan(ran)
  const { notifications } = await bellOf(on.hub, on.ana, on.company)
  assert.deepEqual(
    notifications.map((each) => [each.kind, each.code ?? null, each.conversationId ?? null]),
    [
      ['AUTOMATION_PAUSED', null, null],
      ['AUTOMATION_FAILED', 'MODEL_NO_ACCOUNT', null],
    ],
  )
  assert.equal(on.mail.sent.length, 2, 'uma por execução, e o e-mail só da gravação nova')
})

test('o sino: só as da pessoa, da mais nova para a mais velha, 30 por página, com as não lidas; marcar lê só as dela', async (t) => {
  const on = await notifying(t)
  const bia = await memberOn(on.hub, on.companyId, BIA, 'member')
  const other = await plantCompany(on.hub.test, on.ana.id, 'Outra Empresa')
  const mine = Array.from({ length: 31 }, () => endedRun(on, { trigger: 'MANUAL' }))
  for (const ran of mine) await on.hub.notify.automationRan(ran)
  await on.hub.notify.automationRan(
    endedRun({ companyId: other, ana: on.ana }, { trigger: 'MANUAL' }),
  )
  await on.hub.notify.automationRan(
    endedRun({ companyId: on.companyId, ana: bia }, { trigger: 'MANUAL' }),
  )

  const first = await bellOf(on.hub, on.ana, on.company)
  assert.equal(first.notifications.length, 30)
  assert.equal(first.unread, 31)
  assert.deepEqual(
    first.notifications.map((each) => each.automation.id),
    mine
      .toReversed()
      .slice(0, 30)
      .map((ran) => ran.automationId),
  )
  assert.equal(first.next.kind, 'MORE')
  const page = first.next.kind === 'MORE' ? first.next.page : ''
  const second = await bellOf(on.hub, on.ana, on.company, page)
  assert.deepEqual(
    second.notifications.map((each) => each.automation.id),
    [mine[0]?.automationId],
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
  for (const ran of [endedRun(on), endedRun(on), endedRun(on)])
    await on.hub.notify.automationRan(ran)
  await on.hub.notify.automationRan(endedRun({ companyId: other, ana: on.ana }))
  await on.hub.notify.automationRan(endedRun({ companyId: on.companyId, ana: bia }))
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
  await on.hub.notify.automationRan(endedRun(on))
  await on.hub.notify.automationRan(endedRun({ companyId: on.companyId, ana: bia }))
  await on.hub.notify.automationRan(endedRun({ companyId: other, ana: on.ana }))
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
      (id, company_id, person_id, kind, automation_id, automation_name, conversation_id, run_id, created_at)
    values ($1::uuid, $2, $3, 'AUTOMATION_DONE', 'schedule_conexus-automation-' || $1::text, 'Resumo', $1::uuid,
      $1::text, $4::timestamptz)`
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

type Changes = Parameters<
  Awaited<ReturnType<typeof notifying>>['hub']['notify']['treatmentChanged']
>[0]

/** A treatment run's changes for these people, as the close hands them to the notices. */
function changed(
  on: Awaited<ReturnType<typeof notifying>>,
  recipients: readonly string[],
  names: readonly string[],
  at: Date,
  run = randomUUID(),
): Changes {
  return names.map((name) => ({
    companyId: CompanyId.parse(on.companyId),
    runId: TreatmentRunId.parse(run),
    name: ModelName.parse(`silver__${name}`),
    kind: 'HELD' as const,
    recipients: recipients.map((each) => PersonId.parse(each)),
    at,
  }))
}

test('avisos de tratamento: a página, o número e a marcação leem os avisos com a continuação de hoje; os de automação já gravados seguem lidos; o insert repetido não grava nada', async (t) => {
  const on = await notifying(t)
  const bia = await memberOn(on.hub, on.companyId, BIA, 'admin')
  await on.hub.notify.automationRan(endedRun(on, { trigger: 'MANUAL' }))
  // The treatment notices carry this instant and the bell lists the newest first, while the automation
  // notice above is stamped by the database's clock, in microseconds: an instant read here, cut to
  // the millisecond, can fall before it.
  const at = new Date(Date.now() + 1_000)
  const names = ['venda', 'compra']
  const first = changed(on, [on.ana.id, bia.id], names, at)
  await on.hub.notify.treatmentChanged(first)
  await on.hub.notify.treatmentChanged(first)

  const bell = await bellOf(on.hub, on.ana, on.company)
  assert.deepEqual(
    bell.notifications.map((each) => [each.kind, each.table ?? null, each.read]),
    [
      ['TREATMENT_HELD', null, false],
      ['TREATMENT_HELD', null, false],
      ['AUTOMATION_DONE', null, false],
    ],
    'the table of a notice is null once it left; the stored automation notice still reads',
  )
  assert.equal(bell.unread, 3)
  assert.equal((await bellOf(on.hub, bia, on.company)).unread, 2, 'each one has their own')
  assert.equal(on.mail.sent.length, 4, 'a repeated insert writes and mails nothing')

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
  assert.equal((await bellOf(on.hub, bia, on.company)).unread, 2, 'marcar é só das dela')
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
