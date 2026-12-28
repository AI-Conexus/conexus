import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { mailServer } from '../../../infra/mail/test-mail.ts'
import { bellOf } from '../../../platform/notifications/test-notifications.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { until } from '../../../testing/test-until.ts'
import { COPY_TIMEZONE } from '../ingestion/index.ts'
import type { TreatmentOn } from './test-treatment.ts'
import {
  built,
  closedRun,
  consuming,
  linesOf,
  TreatTaskResult,
  tableOf,
  treatmentOn,
  treatResult,
} from './test-treatment.ts'

const NOTAS = 'silver__sankhya__notas'
const PARCEIROS = 'silver__sankhya__parceiros'

function held(name: string) {
  return { name, status: 'HELD', tests: [{ id: 'sem_nulo', outcome: 'FAIL', failures: 2 }] }
}
function skipped(name: string) {
  return { name, status: 'SKIPPED' }
}
function failed(name: string) {
  return { name, status: 'FAILED', failure: 'TREAT_SWAP_FAILED', line: null }
}

/** A world with the company's four kinds of person and the mail provider's double. */
const LABEL = { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' }

async function noticing(t: TestContext) {
  const mail = await mailServer(t)
  const on = await treatmentOn(t, { mailUrl: mail.url })
  const bia = await on.member('Bia', 'admin')
  const davi = await on.member('Davi', 'developer')
  const caio = await on.member('Caio', 'member')
  return { on, mail, bia, davi, caio }
}

async function nicknameOf(on: TreatmentOn) {
  const [row] = await on.rows(`select nickname from auth.company where id = $1`, [on.companyId])
  return String(row?.nickname)
}

/** A copy that ends opens a run, and its task leaves this result, which the Hub's queue reads (T19). */
async function endedByQueue(t: TestContext, on: TreatmentOn, models: object[]) {
  await on.copyEnded()
  const run = (await on.treatRuns()).at(-1)
  assert.ok(run !== undefined)
  on.leaves(run.id, treatResult(run.id, models))
  await consuming(t, on)
  await closedRun(on, run.id)
  await on.hub.treatment.idle()
  return run
}

/** The same close by the door the queue calls (`closeStopped`), which answers when the notices are written. */
async function ended(on: TreatmentOn, models: object[], result = models) {
  await on.copyEnded()
  const run = (await on.treatRuns()).at(-1)
  assert.ok(run !== undefined)
  const sent = TreatTaskResult.parse(JSON.parse(treatResult(run.id, result)))
  await on.hub.treatment.hooks.closeStopped(on.companyId, run.id, { exitCode: 0, result: sent })
  return run
}

async function bellKinds(on: TreatmentOn, who: Person) {
  const { notifications } = await bellOf(on.hub, who, `/api/companies/${on.companyId}`)
  return notifications.map((each) => `${each.kind} ${each.table?.name ?? '-'}`).toReversed()
}

test('só quem aprova: o Dono e o Administrador recebem "travou" e "voltou" no sino e por e-mail, uma por mudança; o Desenvolvedor e o Membro, nenhum', async (t) => {
  const { on, mail, bia, davi, caio } = await noticing(t)
  const table = tableOf(await on.listed(), 'silver', 'sankhya__notas')
  assert.equal(table.layer, 'silver')
  const label = table.layer === 'silver' ? table.label['pt-BR'] : ''
  const origin = `${String(on.config.publicOrigin)}/${await nicknameOf(on)}`

  await endedByQueue(t, on, [held(NOTAS), built(PARCEIROS)])
  await until(() => mail.sent.length === 2, 'the two e-mails of "travou"')
  const venda = `${origin}/data/silver/sankhya__notas`
  assert.deepEqual(mail.sent.map((sent) => sent.to).toSorted(), [
    'ana@example.test',
    'bia@example.test',
  ])
  for (const sent of mail.sent) {
    assert.equal(sent.subject, `Conexus: ${label} travou`)
    assert.match(
      sent.text,
      new RegExp(
        `A tabela ${label} não trocou na execução das \\d{2}:\\d{2}: um teste que trava falhou, ou uma tabela que ela confere não trocou\\. A versão anterior segue no ar\\.`,
      ),
    )
    assert.ok(sent.text.includes('Abrir a tabela'))
    assert.ok(sent.text.includes(venda) && sent.html.includes(venda))
    assert.ok(!sent.text.includes('sem_nulo'), 'nothing of the test, nothing of the data')
  }
  for (const who of [on.ana, bia]) {
    const bell = await bellOf(on.hub, who, `/api/companies/${on.companyId}`)
    assert.deepEqual(
      bell.notifications.map((each) => [each.kind, each.table, each.read]),
      [['TREATMENT_HELD', { layer: 'silver', name: 'sankhya__notas', label: LABEL }, false]],
    )
    assert.equal(bell.unread, 1)
  }
  for (const who of [davi, caio]) assert.deepEqual(await bellKinds(on, who), [])

  await ended(on, [held(NOTAS), built(PARCEIROS)])
  assert.equal(mail.sent.length, 2, 'two HELD in a row tell nothing more')
  assert.deepEqual(await bellKinds(on, on.ana), ['TREATMENT_HELD sankhya__notas'])

  await ended(on, [built(NOTAS), built(PARCEIROS)])
  assert.deepEqual(await bellKinds(on, bia), [
    'TREATMENT_HELD sankhya__notas',
    'TREATMENT_BACK sankhya__notas',
  ])
  assert.deepEqual(
    mail.sent
      .slice(2)
      .map((sent) => sent.subject)
      .toSorted(),
    [`Conexus: ${label} voltou`, `Conexus: ${label} voltou`],
  )
  const back = mail.sent[2]
  assert.match(
    back?.text ?? '',
    new RegExp(`A tabela ${label} voltou a trocar na execução das \\d{2}:\\d{2}\\.`),
  )

  await ended(on, [built(NOTAS), built(PARCEIROS)])
  assert.equal(mail.sent.length, 4, 'a table that builds again after "voltou" tells nothing')
  assert.equal((await bellOf(on.hub, on.ana, `/api/companies/${on.companyId}`)).unread, 2)
})

test('a hora do e-mail é a do fuso das cópias', async (t) => {
  const { on, mail } = await noticing(t)
  await ended(on, [held(NOTAS), built(PARCEIROS)])
  await until(() => mail.sent.length === 2, 'the two e-mails of "travou"')
  const [row] = await on.rows(`select created_at from notifications.notification limit 1`)
  assert.ok(row?.created_at instanceof Date)
  const hour = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: COPY_TIMEZONE,
  }).format(row.created_at)
  assert.ok(mail.sent[0]?.text.includes(`na execução das ${hour}:`), mail.sent[0]?.text)
})

test('uma por mudança: HELD, SKIPPED, HELD e HELD, FAILED, HELD avisam uma vez; HELD, SKIPPED, BUILT e HELD, FAILED, BUILT dão "voltou"', async (t) => {
  const { on, mail } = await noticing(t)
  await ended(on, [held(NOTAS), held(PARCEIROS)])
  await ended(on, [skipped(NOTAS), failed(PARCEIROS)])
  await ended(on, [held(NOTAS), held(PARCEIROS)])
  assert.deepEqual((await bellKinds(on, on.ana)).toSorted(), [
    'TREATMENT_HELD sankhya__notas',
    'TREATMENT_HELD sankhya__parceiros',
  ])
  assert.equal(
    mail.sent.length,
    4,
    'once each, to two people, though SKIPPED or FAILED came between',
  )

  await ended(on, [skipped(NOTAS), failed(PARCEIROS)])
  await ended(on, [built(NOTAS), built(PARCEIROS)])
  assert.deepEqual(
    (await bellKinds(on, on.ana)).filter((line) => line.startsWith('TREATMENT_BACK')).toSorted(),
    ['TREATMENT_BACK sankhya__notas', 'TREATMENT_BACK sankhya__parceiros'],
  )
  assert.equal(mail.sent.length, 8)
})

test('um resultado repetido não avisa de novo', async (t) => {
  const { on, mail } = await noticing(t)
  const run = await ended(on, [held(NOTAS), built(PARCEIROS)])
  const again = TreatTaskResult.parse(
    JSON.parse(treatResult(run.id, [held(NOTAS), built(PARCEIROS)])),
  )
  await on.hub.treatment.hooks.closeStopped(on.companyId, run.id, { exitCode: 0, result: again })
  assert.deepEqual(await bellKinds(on, on.ana), ['TREATMENT_HELD sankhya__notas'])
  assert.equal(mail.sent.length, 2)
})

test('o e-mail recusado não desfaz o aviso nem a rodada; o aviso que não grava não desfaz a rodada e imprime TREATMENT_NOTICE_FAILED', async (t) => {
  const { on, mail } = await noticing(t)
  mail.state.mode = 'FAIL'
  const run = await ended(on, [held(NOTAS), built(PARCEIROS)])
  assert.deepEqual(await bellKinds(on, on.ana), ['TREATMENT_HELD sankhya__notas'])
  const refused = linesOf(on, 'TREATMENT_MAIL_FAILED')
  assert.equal(refused.length, 2, 'one line per refused e-mail')
  assert.equal(refused[0]?.failure, 'MAIL_UNAVAILABLE')
  assert.ok(
    !JSON.stringify(on.hub.lines).includes('ana@example.test'),
    'no line carries the address',
  )
  const [row] = await on.rows(`select state from treatment.run where id = $1`, [run.id])
  assert.equal(row?.state, 'DONE')

  await on.rows(
    `alter table notifications.notification add constraint refuse_all check (false) not valid`,
  )
  const second = await ended(on, [built(NOTAS), built(PARCEIROS)])
  const lines = linesOf(on, 'TREATMENT_NOTICE_FAILED')
  assert.equal(lines.length, 2, 'one line per notice that could not be written')
  assert.equal(lines[0]?.runId, second.id)
  const [closed] = await on.rows(`select state, ended_at from treatment.run where id = $1`, [
    second.id,
  ])
  assert.equal(closed?.state, 'DONE')
  assert.notEqual(closed?.ended_at, null)
  assert.deepEqual(await bellKinds(on, on.ana), ['TREATMENT_HELD sankhya__notas'])
})

test('o Negócio abre pelo nome; a tabela que saiu fica sem endereço no sino', async (t) => {
  const { on, mail } = await noticing(t)
  const venda = await on.proposed('select nunota from silver.sankhya__notas')
  await on.approved(venda.id, venda.version)
  await ended(on, [built(NOTAS), built(PARCEIROS), held('gold__venda')])
  await until(() => mail.sent.length === 2, 'the e-mails of "travou"')
  const link = `${String(on.config.publicOrigin)}/${await nicknameOf(on)}/data/gold/venda`
  for (const sent of mail.sent) {
    assert.equal(sent.subject, 'Conexus: venda travou', 'a Negócio table is named by its name')
    assert.ok(sent.text.includes(link))
  }
  const { notifications } = await bellOf(on.hub, on.ana, `/api/companies/${on.companyId}`)
  assert.deepEqual(
    notifications.map((each) => each.table),
    [{ layer: 'gold', name: 'venda' }],
  )

  await on.rows(`delete from treatment.model where id = $1`, [venda.id])
  const left = await bellOf(on.hub, on.ana, `/api/companies/${on.companyId}`)
  assert.deepEqual(
    left.notifications.map((each) => [each.kind, each.table]),
    [['TREATMENT_HELD', null]],
  )
})

test('a tabela que saiu antes do e-mail leva à página da empresa pelo apelido', async (t) => {
  const { on, mail } = await noticing(t)
  const venda = await on.proposed('select nunota from silver.sankhya__notas')
  await on.approved(venda.id, venda.version)
  await on.rows(`delete from treatment.model where id = $1`, [venda.id])

  await ended(on, [built(NOTAS), built(PARCEIROS), held('gold__venda')])

  await until(() => mail.sent.length === 2, 'the e-mails of "travou"')
  const home = `${String(on.config.publicOrigin)}/${await nicknameOf(on)}`
  for (const sent of mail.sent) {
    assert.ok(sent.text.includes(`${home}\n`) || sent.text.includes(`${home} `), sent.text)
    assert.ok(!sent.text.includes('/data/'), sent.text)
  }
})

test('a empresa sem apelido recebe o link pelo id, a única página que ela tem, para a tabela e para a que saiu', async (t) => {
  const { on, mail } = await noticing(t)
  await on.rows(`update auth.company set nickname = null where id = $1`, [on.companyId])

  await ended(on, [held(NOTAS), built(PARCEIROS)])

  await until(() => mail.sent.length === 2, 'the e-mails of "travou"')
  const page = `${String(on.config.publicOrigin)}/companies/${on.companyId}`
  for (const sent of mail.sent) {
    assert.ok(sent.text.includes(page), sent.text)
    assert.ok(!sent.text.includes('/data/'), sent.text)
  }
})
